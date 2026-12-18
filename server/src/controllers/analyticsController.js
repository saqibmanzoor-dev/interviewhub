import User from '../models/User.js';
import Interview from '../models/Interview.js';
import InterviewEvaluation from '../models/InterviewEvaluation.js';
import AnalyticsEvent from '../models/AnalyticsEvent.js';

export async function getOverview(_req, res, next) {
  try {
    const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);

    const [
      userCounts,
      interviewCounts,
      avgDurationData,
      codeExecutionsCount,
      ratingAverages,
      recentDailyTrends
    ] = await Promise.all([
      User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
      Interview.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Interview.aggregate([
        {
          $match: {
            status: 'completed',
            actualStart: { $ne: null },
            actualEnd: { $ne: null }
          }
        },
        {
          $project: {
            durationMinutes: {
              $max: [0, { $divide: [{ $subtract: ['$actualEnd', '$actualStart'] }, 1000 * 60] }]
            }
          }
        },
        {
          $group: {
            _id: null,
            avgDuration: { $avg: '$durationMinutes' },
            count: { $sum: 1 }
          }
        }
      ]),
      AnalyticsEvent.countDocuments({ eventType: 'code_executed' }),
      InterviewEvaluation.aggregate([
        {
          $group: {
            _id: null,
            problemSolving: { $avg: '$ratings.problemSolving' },
            dataStructures: { $avg: '$ratings.dataStructures' },
            codeQuality: { $avg: '$ratings.codeQuality' },
            communication: { $avg: '$ratings.communication' },
            systemDesign: { $avg: '$ratings.systemDesign' },
            overallScore: { $avg: '$ratings.overallScore' },
            count: { $sum: 1 }
          }
        }
      ]),
      Interview.aggregate([
        { $match: { scheduledStart: { $gte: fourteenDaysAgo } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$scheduledStart' } },
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } }
          }
        },
        { $sort: { _id: 1 } }
      ])
    ]);

    const usersByRole = userCounts.reduce((acc, curr) => {
      acc[curr._id] = curr.count;
      return acc;
    }, {});

    const interviewsByStatus = interviewCounts.reduce((acc, curr) => {
      acc[curr._id] = curr.count;
      return acc;
    }, {});

    const totalUsers = Object.values(usersByRole).reduce((a, b) => a + b, 0);
    const totalInterviews = Object.values(interviewsByStatus).reduce((a, b) => a + b, 0);
    const completed = interviewsByStatus['completed'] || 0;
    const scheduled = interviewsByStatus['scheduled'] || 0;
    const inProgress = interviewsByStatus['in-progress'] || 0;
    const cancelled = interviewsByStatus['cancelled'] || 0;

    const completionRate = totalInterviews > 0 ? Math.round((completed / totalInterviews) * 100) : 0;
    const cancellationRate = totalInterviews > 0 ? Math.round((cancelled / totalInterviews) * 100) : 0;
    const avgDuration = avgDurationData.length > 0 ? Math.round(avgDurationData[0].avgDuration) : 0;

    const r = ratingAverages[0] || null;
    const round1 = (n) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10) / 10 : 0);

    return res.json({
      success: true,
      data: {
        totalUsers,
        totalCandidates: usersByRole['candidate'] || 0,
        totalInterviewers: usersByRole['interviewer'] || 0,
        totalRecruiters: usersByRole['recruiter'] || 0,
        totalAdmins: usersByRole['admin'] || 0,
        totalInterviews,
        scheduled,
        inProgress,
        completed,
        cancelled,
        completionRate,
        cancellationRate,
        averageDurationMinutes: avgDuration,
        codeExecutionsCount,
        evaluationCount: r?.count || 0,
        averageScore: round1(r?.overallScore),
        competencyScores: {
          problemSolving: round1(r?.problemSolving),
          dataStructures: round1(r?.dataStructures),
          codeQuality: round1(r?.codeQuality),
          communication: round1(r?.communication),
          systemDesign: round1(r?.systemDesign)
        },
        dailyTrends: recentDailyTrends.map((d) => ({
          date: d._id,
          total: d.total,
          completed: d.completed
        }))
      }
    });
  } catch (err) {
    return next(err);
  }
}

export async function getInterviewTrends(req, res, next) {
  try {
    const rawDays = parseInt(req.query.days, 10);
    const days = Number.isFinite(rawDays) ? Math.min(Math.max(rawDays, 1), 365) : 14;
    const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const [dailyActivity, recommendationBreakdown, ratingAverages] = await Promise.all([
      Interview.aggregate([
        { $match: { scheduledStart: { $gte: startDate } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$scheduledStart' } },
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
            scheduled: { $sum: { $cond: [{ $eq: ['$status', 'scheduled'] }, 1, 0] } },
            cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } }
          }
        },
        { $sort: { _id: 1 } }
      ]),
      InterviewEvaluation.aggregate([
        { $group: { _id: '$recommendation', count: { $sum: 1 } } }
      ]),
      InterviewEvaluation.aggregate([
        {
          $group: {
            _id: null,
            avgProblemSolving: { $avg: '$ratings.problemSolving' },
            avgDataStructures: { $avg: '$ratings.dataStructures' },
            avgCodeQuality: { $avg: '$ratings.codeQuality' },
            avgCommunication: { $avg: '$ratings.communication' },
            avgSystemDesign: { $avg: '$ratings.systemDesign' },
            avgOverall: { $avg: '$ratings.overallScore' }
          }
        }
      ])
    ]);

    return res.json({
      success: true,
      data: {
        trends: dailyActivity.map((d) => ({
          date: d._id,
          total: d.total,
          completed: d.completed,
          scheduled: d.scheduled,
          cancelled: d.cancelled
        })),
        recommendations: recommendationBreakdown.map((r) => ({
          name: r._id,
          value: r.count
        })),
        skillAverages: ratingAverages[0] || {
          avgProblemSolving: 0,
          avgDataStructures: 0,
          avgCodeQuality: 0,
          avgCommunication: 0,
          avgSystemDesign: 0,
          avgOverall: 0
        }
      }
    });
  } catch (err) {
    return next(err);
  }
}

export async function getInterviewerWorkload(_req, res, next) {
  try {
    const workload = await Interview.aggregate([
      { $unwind: '$interviewerIds' },
      {
        $group: {
          _id: '$interviewerIds',
          totalAssigned: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
          upcoming: { $sum: { $cond: [{ $eq: ['$status', 'scheduled'] }, 1, 0] } }
        }
      },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'interviewer'
        }
      },
      { $unwind: '$interviewer' },
      {
        $project: {
          name: '$interviewer.name',
          email: '$interviewer.email',
          avatar: '$interviewer.avatar',
          totalAssigned: 1,
          completed: 1,
          upcoming: 1,
          completionRate: {
            $cond: [
              { $gt: ['$totalAssigned', 0] },
              { $round: [{ $multiply: [{ $divide: ['$completed', '$totalAssigned'] }, 100] }, 0] },
              0
            ]
          }
        }
      },
      { $sort: { totalAssigned: -1 } }
    ]);

    return res.json({ success: true, count: workload.length, data: workload });
  } catch (err) {
    return next(err);
  }
}

export async function getActivityStream(_req, res, next) {
  try {
    const events = await AnalyticsEvent.find()
      .populate('actorId', 'name avatar role')
      .populate('interviewId', 'title status')
      .sort({ occurredAt: -1 })
      .limit(30);

    return res.json({ success: true, count: events.length, data: events });
  } catch (err) {
    return next(err);
  }
}
