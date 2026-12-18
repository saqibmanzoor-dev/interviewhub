import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { Strategy as JwtStrategy, ExtractJwt } from 'passport-jwt';
import User from '../models/User.js';
import { getAccessSecret } from '../utils/token.js';

export function configurePassport() {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const callbackUrl = process.env.GOOGLE_CALLBACK_URL || '/api/v1/auth/google/callback';

  // 1. Passport JWT Strategy (reads secret dynamically via secretOrKeyProvider)
  const jwtOptions = {
    jwtFromRequest: ExtractJwt.fromExtractors([
      ExtractJwt.fromAuthHeaderAsBearerToken()
    ]),
    secretOrKeyProvider: (_req, _rawJwtToken, done) => {
      try {
        done(null, getAccessSecret());
      } catch (err) {
        done(err);
      }
    }
  };

  passport.use(new JwtStrategy(jwtOptions, async (jwtPayload, done) => {
    try {
      if (!jwtPayload?.id) return done(null, false);
      const user = await User.findById(jwtPayload.id).select('-passwordHash');
      if (user) {
        return done(null, user);
      }
      return done(null, false);
    } catch (err) {
      return done(err, false);
    }
  }));

  // 2. Passport Google OAuth 2.0 Strategy (never escalates or overwrites existing roles)
  if (clientId && clientSecret) {
    passport.use(new GoogleStrategy({
      clientID: clientId,
      clientSecret: clientSecret,
      callbackURL: callbackUrl
    }, async (_accessToken, _refreshToken, profile, done) => {
      try {
        const primaryEmail = profile.emails?.[0];
        const email = primaryEmail?.value?.toLowerCase();
        const isEmailVerified = primaryEmail?.verified !== false && profile._json?.email_verified !== false;

        if (!email || !isEmailVerified) {
          return done(new Error('Google account must have a verified email address.'), null);
        }

        let user = await User.findOne({ email });
        if (!user) {
          user = await User.create({
            name: profile.displayName || profile.name?.givenName || email.split('@')[0],
            email,
            role: 'candidate',
            title: '',
            avatar: profile.photos?.[0]?.value || '',
            emailVerified: true,
            authProviders: [{ provider: 'google', providerUserId: profile.id }]
          });
        } else {
          const hasProvider = user.authProviders?.some(
            (p) => p.provider === 'google' && p.providerUserId === profile.id
          );
          if (!hasProvider) {
            user.authProviders = [...(user.authProviders || []), { provider: 'google', providerUserId: profile.id }];
            await user.save();
          }
        }

        return done(null, user);
      } catch (err) {
        return done(err, null);
      }
    }));
  }

  return passport;
}

export default passport;
