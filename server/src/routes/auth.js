import { Router } from 'express';
import { OAuth2Client } from 'google-auth-library';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import User from '../models/User.js';
import Session from '../models/Session.js';
import Course from '../models/Course.js';
import { requireAuth } from '../middleware/auth.js';
import asyncHandler from '../middleware/asyncHandler.js';

const router = Router();
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const validDeviceId = s => typeof s === 'string' && /^[a-zA-Z0-9-]{16,80}$/.test(s);
export const sessionCookieOptions = Object.freeze({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
  path: '/',
});

router.post('/google', asyncHandler(async (req, res) => {
  const { credential, accessToken, courseId, deviceId } = req.body || {};
  if ((!credential && !accessToken) || !validDeviceId(deviceId)) return res.status(400).json({ message: 'Missing credential or valid device id' });
  let payload;
  if (credential) {
    const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: process.env.GOOGLE_CLIENT_ID });
    payload = ticket.getPayload();
  } else {
    const tokenInfo = await googleClient.getTokenInfo(accessToken);
    const tokenAudiences = [tokenInfo.aud, tokenInfo.audience, tokenInfo.issued_to];
    const tokenSubject = tokenInfo.sub || tokenInfo.user_id;
    const tokenEmailVerified = tokenInfo.email_verified ?? tokenInfo.verified_email;
    if (
      !process.env.GOOGLE_CLIENT_ID ||
      !tokenAudiences.includes(process.env.GOOGLE_CLIENT_ID)
    ) {
      return res.status(401).json({ message: 'Google login client configuration mismatch' });
    }
    if (
      tokenEmailVerified !== undefined &&
      tokenEmailVerified !== true &&
      tokenEmailVerified !== 'true'
    ) {
      return res.status(401).json({ message: 'Google email not verified' });
    }
    const profileResponse = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!profileResponse.ok) return res.status(401).json({ message: 'Google profile could not be verified' });
    payload = await profileResponse.json();
    if (
      (tokenSubject && payload.sub !== tokenSubject) ||
      (tokenInfo.email && payload.email?.toLowerCase() !== tokenInfo.email.toLowerCase()) ||
      (payload.email_verified !== true && payload.email_verified !== 'true')
    ) {
      return res.status(401).json({ message: 'Google email not verified' });
    }
  }
  if (!payload?.email || (payload.email_verified !== true && payload.email_verified !== 'true')) return res.status(401).json({ message: 'Google email not verified' });
  const email = payload.email.toLowerCase();
  const isAdmin = email === (process.env.ADMIN_EMAIL || '').toLowerCase();
  let user = await User.findOne({ email });
  if (!user) {
    let selectedCourse;
    if (!isAdmin) {
      if (!courseId || !await Course.findById(courseId)) return res.status(400).json({ message: 'Select a valid course' });
      selectedCourse = courseId;
    }
    user = await User.create({
      name: payload.name || payload.email,
      email,
      googleId: payload.sub,
      role: isAdmin ? 'admin' : 'student',
      status: isAdmin ? 'approved' : 'pending',
      ...(selectedCourse && { selectedCourse }),
    });
  } else {
    user.googleId = payload.sub;
    if (!isAdmin && user.role !== 'admin' && user.status === 'pending') {
      if (!courseId && !user.selectedCourse) {
        return res.status(400).json({ message: 'Select a valid course' });
      }
      if (courseId) {
        if (!await Course.findById(courseId)) return res.status(400).json({message:'Invalid course'});
        user.selectedCourse = courseId;
      }
    }
    await user.save();
  }
  if (isAdmin && (user.role !== 'admin' || user.status !== 'approved')) {
    user.role = 'admin';
    user.status = 'approved';
    await user.save();
  }
  let sessionToken;
  if (user.status === 'approved') {
    // Replacing the account's session limits it to one active device.
    sessionToken = jwt.sign({ uid: user._id.toString(), deviceId }, process.env.JWT_SECRET, { expiresIn: '7d' });
    await Session.findOneAndUpdate({ userId: user._id }, { userId: user._id, deviceId, tokenHash: hash(sessionToken), expiresAt: new Date(Date.now()+7*24*60*60*1000) }, { upsert: true });
    res.cookie('session', sessionToken, { ...sessionCookieOptions, maxAge: 7*24*60*60*1000 });
  }
  res.json({ user: { id: user._id, name: user.name, email: user.email, role: user.role, status: user.status, courseId: user.selectedCourse, coursePartId: user.selectedCoursePart, coursePartIds: user.selectedCourseParts }, loggedIn: user.status === 'approved', ...(sessionToken && { sessionToken }) });
}));
router.get('/me', requireAuth, (req,res) => res.json({ user: { id:req.user._id, name:req.user.name, email:req.user.email, role:req.user.role, status:req.user.status, courseId:req.user.selectedCourse, coursePartId:req.user.selectedCoursePart, coursePartIds:req.user.selectedCourseParts } }));
router.post('/logout', asyncHandler(async (req,res) => {
  const token = req.headers.authorization?.replace(/^Bearer\s+/,'') || req.cookies?.session;
  if (token) {
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET, { ignoreExpiration: true });
      if (typeof payload !== 'string' && payload.uid) {
        await Session.deleteOne({ userId: payload.uid, tokenHash: hash(token) });
      }
    } catch (error) {
      if (!(error instanceof jwt.JsonWebTokenError)) throw error;
    }
  }
  res.clearCookie('session', sessionCookieOptions);
  res.json({ok:true});
}));
router.post('/device-reset-request', requireAuth, asyncHandler(async(req,res)=>res.status(202).json({message:'Request submitted. Contact admin for device reset.'})));
export default router;
