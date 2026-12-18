import mongoose from 'mongoose';
import Interview from '../models/Interview.js';
import ChatMessage from '../models/ChatMessage.js';
import User from '../models/User.js';
import { verifyAccessToken } from '../utils/token.js';
import { sanitizeChallengeForUser } from '../controllers/challengeController.js';

// Map<canonicalMeetingCode, Map<socketId, { socketId, userId, name, role, mic, video }>>
const interviewRooms = new Map();
// Map<canonicalMeetingCode, { interviewObjectId: string }>
const roomMeta = new Map();

export function setupInterviewSockets(io) {
  // Optional JWT authentication middleware on Socket.IO handshake
  io.use(async (socket, next) => {
    try {
      const rawToken =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization?.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.slice(7).trim()
          : null);

      if (typeof rawToken === 'string' && rawToken.trim()) {
        const decoded = verifyAccessToken(rawToken.trim());
        if (decoded?.id && mongoose.Types.ObjectId.isValid(decoded.id)) {
          const user = await User.findById(decoded.id).select('-passwordHash');
          if (user) {
            socket.data.user = {
              id: user._id.toString(),
              name: user.name,
              role: user.role
            };
          }
        }
      }
    } catch {
      // Guest candidates may still join by valid meetingCode
      socket.data.user = null;
    }
    next();
  });

  io.on('connection', (socket) => {
    let currentRoomCode = null;
    let currentInterviewObjectId = null;
    let currentParticipant = null;

    const leaveCurrentRoom = () => {
      if (!currentRoomCode) return;
      socket.leave(currentRoomCode);
      const roomMap = interviewRooms.get(currentRoomCode);
      if (roomMap) {
        roomMap.delete(socket.id);
        socket.to(currentRoomCode).emit('room:participant-left', {
          socketId: socket.id,
          userId: currentParticipant?.userId,
          participants: Array.from(roomMap.values())
        });
        if (roomMap.size === 0) {
          interviewRooms.delete(currentRoomCode);
          roomMeta.delete(currentRoomCode);
        }
      }
      currentRoomCode = null;
      currentInterviewObjectId = null;
      currentParticipant = null;
    };

    const isStaffInRoom = () =>
      Boolean(
        socket.data.user &&
        ['interviewer', 'recruiter', 'admin'].includes(socket.data.user.role)
      );

    socket.on('room:join', async (payload = {}) => {
      try {
        const rawRoom = typeof payload?.interviewId === 'string' ? payload.interviewId.trim() : '';
        if (!rawRoom) return;

        // Clean up any prior room membership before joining a new room
        if (currentRoomCode) {
          leaveCurrentRoom();
        }

        const isObjectId = /^[0-9a-fA-F]{24}$/.test(rawRoom);
        const interview = isObjectId
          ? await Interview.findById(rawRoom).populate('challengeId')
          : await Interview.findOne({ meetingCode: rawRoom.toLowerCase() }).populate('challengeId');

        if (!interview) {
          socket.emit('room:error', { message: 'Interview room not found.' });
          return;
        }

        // Canonicalize room key to meetingCode so _id and meetingCode join the SAME room
        const canonicalCode = (interview.meetingCode || interview._id.toString()).toLowerCase();
        currentRoomCode = canonicalCode;
        currentInterviewObjectId = interview._id.toString();

        const authUser = socket.data.user;
        const guestName =
          typeof payload?.user?.name === 'string' && payload.user.name.trim()
            ? payload.user.name.trim().slice(0, 80)
            : 'Guest Candidate';

        currentParticipant = {
          socketId: socket.id,
          userId: authUser?.id || `guest_${socket.id}`,
          name: authUser?.name || guestName,
          role: authUser?.role || 'candidate',
          mic: true,
          video: true
        };

        socket.join(canonicalCode);

        if (!interviewRooms.has(canonicalCode)) {
          interviewRooms.set(canonicalCode, new Map());
        }
        roomMeta.set(canonicalCode, { interviewObjectId: currentInterviewObjectId });

        const roomMap = interviewRooms.get(canonicalCode);
        roomMap.set(socket.id, currentParticipant);

        const participantsList = Array.from(roomMap.values());
        const messages = await ChatMessage.find({ interviewId: interview._id })
          .sort({ createdAt: 1 })
          .limit(100)
          .lean();

        const sanitizedChallenge = interview.challengeId
          ? sanitizeChallengeForUser(interview.challengeId, currentParticipant.role)
          : null;

        socket.emit('room:state', {
          roomCode: canonicalCode,
          participants: participantsList,
          activeCode: interview.activeCode || '',
          activeLanguage: interview.activeLanguage || 'javascript',
          challenge: sanitizedChallenge,
          messages
        });

        socket.to(canonicalCode).emit('room:participant-joined', {
          participant: currentParticipant,
          participants: participantsList
        });
      } catch (err) {
        console.error('[Socket room:join Error]', err.message);
      }
    });

    // WebRTC signaling (strictly verified to be within the same room)
    const forwardWebRtcSignal = (eventName, payload = {}) => {
      if (!currentRoomCode) return;
      const targetSocketId = typeof payload?.targetSocketId === 'string' ? payload.targetSocketId : '';
      const roomMap = interviewRooms.get(currentRoomCode);
      if (!targetSocketId || !roomMap || !roomMap.has(targetSocketId)) return;

      const forwardData = { senderSocketId: socket.id };
      if (eventName === 'webrtc:ice-candidate') {
        forwardData.candidate = payload.candidate;
      } else {
        forwardData.sdp = payload.sdp;
      }
      io.to(targetSocketId).emit(eventName, forwardData);
    };

    socket.on('webrtc:offer', (payload) => forwardWebRtcSignal('webrtc:offer', payload));
    socket.on('webrtc:answer', (payload) => forwardWebRtcSignal('webrtc:answer', payload));
    socket.on('webrtc:ice-candidate', (payload) => forwardWebRtcSignal('webrtc:ice-candidate', payload));

    socket.on('media:toggle', (payload = {}) => {
      if (!currentRoomCode || !interviewRooms.has(currentRoomCode)) return;
      const roomMap = interviewRooms.get(currentRoomCode);
      const p = roomMap.get(socket.id);
      if (!p) return;

      if (typeof payload.mic === 'boolean') p.mic = payload.mic;
      if (typeof payload.video === 'boolean') p.video = payload.video;
      roomMap.set(socket.id, p);

      socket.to(currentRoomCode).emit('media:state-updated', {
        socketId: socket.id,
        mic: p.mic,
        video: p.video,
        participants: Array.from(roomMap.values())
      });
    });

    socket.on('editor:change', async (payload = {}) => {
      if (!currentRoomCode || !currentInterviewObjectId) return;
      const { code, language } = payload;

      socket.to(currentRoomCode).emit('editor:update', {
        code,
        language,
        senderId: currentParticipant?.userId,
        senderName: currentParticipant?.name
      });

      const update = {};
      if (typeof code === 'string') update.activeCode = code;
      if (typeof language === 'string' && language.trim()) update.activeLanguage = language.trim();

      if (Object.keys(update).length > 0) {
        Interview.updateOne({ _id: currentInterviewObjectId }, { $set: update }).catch(() => {});
      }
    });

    socket.on('editor:cursor', (payload = {}) => {
      if (!currentRoomCode) return;
      socket.to(currentRoomCode).emit('editor:cursor-update', {
        socketId: socket.id,
        userId: currentParticipant?.userId,
        name: currentParticipant?.name,
        position: payload.position
      });
    });

    // Only authenticated interviewers/recruiters/admins can switch the active challenge
    socket.on('editor:set-challenge', async (payload = {}) => {
      if (!currentRoomCode || !currentInterviewObjectId || !isStaffInRoom()) return;
      const challengeId = payload?.challengeId;
      if (challengeId !== null && !mongoose.Types.ObjectId.isValid(String(challengeId))) return;

      try {
        const interview = await Interview.findByIdAndUpdate(
          currentInterviewObjectId,
          { challengeId: challengeId || null },
          { new: true }
        ).populate('challengeId');

        if (!interview) return;

        // Emit role-appropriate challenge payload to each participant in the room
        const roomMap = interviewRooms.get(currentRoomCode);
        if (roomMap) {
          for (const [sid, p] of roomMap.entries()) {
            io.to(sid).emit('editor:challenge-updated', {
              challenge: interview.challengeId
                ? sanitizeChallengeForUser(interview.challengeId, p.role)
                : null,
              activeCode: interview.activeCode
            });
          }
        }
      } catch (err) {
        console.error('[Socket set-challenge Error]', err.message);
      }
    });

    socket.on('editor:run-result', (result = {}) => {
      if (!currentRoomCode) return;
      io.to(currentRoomCode).emit('editor:run-result', {
        ...result,
        runnerName: currentParticipant?.name || 'Participant'
      });
    });

    socket.on('chat:message', async (payload = {}) => {
      if (!currentRoomCode || !currentInterviewObjectId || !currentParticipant) return;
      const rawMessage = typeof payload?.message === 'string' ? payload.message.trim() : '';
      if (!rawMessage) return;

      try {
        const senderObjectId = mongoose.Types.ObjectId.isValid(currentParticipant.userId)
          ? currentParticipant.userId
          : null;

        const chatRecord = await ChatMessage.create({
          interviewId: currentInterviewObjectId,
          senderId: senderObjectId,
          senderClientId: currentParticipant.userId,
          senderName: currentParticipant.name,
          senderRole: currentParticipant.role,
          message: rawMessage.slice(0, 2000)
        });

        io.to(currentRoomCode).emit('chat:message', {
          _id: chatRecord._id.toString(),
          senderId: chatRecord.senderId?.toString() || chatRecord.senderClientId,
          senderName: chatRecord.senderName,
          senderRole: chatRecord.senderRole,
          message: chatRecord.message,
          createdAt: chatRecord.createdAt
        });
      } catch (err) {
        console.error('[Socket chat:message Error]', err.message);
      }
    });

    // Only authenticated staff can broadcast session termination
    socket.on('interview:end', async () => {
      if (!currentRoomCode || !currentInterviewObjectId || !isStaffInRoom()) return;
      await Interview.updateOne(
        { _id: currentInterviewObjectId, status: { $nin: ['completed', 'cancelled'] } },
        { $set: { status: 'completed', actualEnd: new Date() } }
      ).catch(() => {});
      io.to(currentRoomCode).emit('interview:ended');
    });

    socket.on('room:leave', leaveCurrentRoom);
    socket.on('disconnect', leaveCurrentRoom);
  });
}
