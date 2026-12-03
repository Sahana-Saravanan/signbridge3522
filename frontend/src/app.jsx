import React, { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { motion, AnimatePresence } from 'framer-motion';

const initialUser = { name: 'Alex Morgan', email: 'alex@signbridge.app', userType: 'hearing', role: 'user' };
const API = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';
const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000';
const ASL_SEQUENCE_LENGTH = 8;
const ASL_CAPTURE_INTERVAL_MS = 200;
function authHeaders(extra = {}) {
  const token = localStorage.getItem('signbridge_token');
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

function speakRecognizedSign(text, onError) {
  const synthesis = window.speechSynthesis;
  const Utterance = window.SpeechSynthesisUtterance;
  if (!synthesis || typeof Utterance !== 'function') return false;
  try {
    const utterance = new Utterance(text);
    utterance.lang = 'en-US';
    utterance.onerror = event => onError(event.error || 'Speech playback failed');
    synthesis.speak(utterance);
  } catch (error) {
    onError(error.message || 'Speech playback failed');
  }
  return true;
}

async function captureAslSequence(video, canvas, isStopped, onPoorLighting) {
  if (video.readyState < 2) return null;
  canvas.width = 320;
  canvas.height = 180;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Could not prepare camera frame');
  const frames = [];
  for (let index = 0; index < ASL_SEQUENCE_LENGTH; index += 1) {
    if (isStopped() || video.readyState < 2) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    if (index === 0) {
      const x = Math.floor(canvas.width * 0.2);
      const y = Math.floor(canvas.height * 0.2);
      const width = Math.floor(canvas.width * 0.6);
      const height = Math.floor(canvas.height * 0.6);
      const { data } = context.getImageData(x, y, width, height);
      let luminanceSum = 0;
      let sampleCount = 0;
      for (let pixel = 0; pixel < data.length; pixel += 16) {
        luminanceSum += 0.299 * data[pixel] + 0.587 * data[pixel + 1] + 0.114 * data[pixel + 2];
        sampleCount += 1;
      }
      if (luminanceSum / sampleCount < 24) {
        onPoorLighting?.();
        return null;
      }
    }
    frames.push(canvas.toDataURL('image/jpeg', 0.65));
    if (index < ASL_SEQUENCE_LENGTH - 1) {
      await new Promise(resolve => window.setTimeout(resolve, ASL_CAPTURE_INTERVAL_MS));
    }
  }
  return frames;
}

function getSignRecognitionStatus(data) {
  if (data.frames_with_hands === 0) {
    return 'No hand detected. Aim the camera at your hand, not the desk; keep the full hand in good light.';
  }
  if (data.status === 'UNKNOWN') {
    return 'Hand detected, but the sign was unclear or below the confidence threshold. Repeat one supported sign with your full hand visible.';
  }
  return data.detail || 'No supported sign recognized.';
}

function isVirtualCamera(device) {
  return /virtual|obs|manycam|snap camera|droidcam|iriun/i.test(device.label);
}

function newId(prefix = 'signbridge') {
  const id = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${id}`;
}

function routeFromLocation() {
  const path = window.location.pathname;
  const callMatch = path.match(/^\/call\/([^/]+)$/);
  if (callMatch) {
    try { return { page: 'call', callId: decodeURIComponent(callMatch[1]) }; }
    catch { return { page: 'landing', callId: '' }; }
  }
  if (['/dashboard', '/asl-chat', '/history', '/profile', '/admin', '/login', '/register', '/forgot'].includes(path)) {
    return { page: path.slice(1), callId: '' };
  }
  if (new URLSearchParams(window.location.search).has('reset')) return { page: 'reset', callId: '' };
  return { page: 'landing', callId: '' };
}

function Icon({ name, size = 20 }) {
  const paths = {
    video: <><rect x="3" y="6" width="13" height="12" rx="3"/><path d="M16 10l5-3v10l-5-3z"/></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></>,
    clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
    chart: <><path d="M3 3v18h18"/><path d="M7 16l4-5 3 3 5-7"/></>,
    mic: <><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8"/></>,
    camera: <><rect x="3" y="6" width="13" height="12" rx="3"/><path d="M16 10l5-3v10l-5-3z"/></>,
    phone: <path d="M22 16.92v3a2 2 0 0 1-2.18 2A19.8 19.8 0 0 1 3.09 5.18 2 2 0 0 1 5.07 3h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.69 2.79a2 2 0 0 1-.45 2.11L9 10.91a16 16 0 0 0 6.09 6.09l1.29-1.29a2 2 0 0 1 2.11-.45c.89.33 1.83.56 2.79.69A2 2 0 0 1 22 16.92z"/>,
    screen: <><rect x="3" y="3" width="18" height="14" rx="2"/><path d="M8 21h8M12 17v4M9 10l3-3 3 3M12 7v6"/></>,
    expand: <><path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/></>,
    more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
    search: <><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></>,
    download: <><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></>,
    settings: <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06-1.42 1.42-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21h-2v-.08a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06-1.42-1.42.06-.06A1.65 1.65 0 0 0 9.5 16.5a1.65 1.65 0 0 0-1.51-1H8v-2h.08A1.65 1.65 0 0 0 9.59 12a1.65 1.65 0 0 0-.33-1.82l-.06-.06 1.42-1.42.06.06a1.65 1.65 0 0 0 1.82.33H13a1.65 1.65 0 0 0 1-1.51V7h2v.08a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06 1.42 1.42-.06.06A1.65 1.65 0 0 0 19.4 11.5c.12.39.58.64 1.02.64H21v2h-.08c-.44 0-.9.25-1.02.86z"/></>,
    logout: <><path d="M10 17l5-5-5-5M15 12H3M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/></>,
    user: <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
    volume: <><path d="M11 5L6 9H2v6h4l5 4zM15.54 8.46a5 5 0 0 1 0 7.07M18.36 5.64a9 9 0 0 1 0 12.72"/></>,
    shield: <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function Logo({ dark = false }) {
  return <div className={`logo ${dark ? 'logo-dark' : ''}`}><span className="logo-mark"><span></span><span></span></span><strong>Sign<span>Bridge</span></strong></div>;
}

function Sidebar({ page, setPage, setCallId, user, setUser }) {
  const items = [
    ['dashboard', 'Dashboard', 'grid'],
    ['call', 'New call', 'video'],
    ['asl-chat', 'ASL Chat', 'volume'],
    ['history', 'Conversations', 'clock'],
    ['profile', 'Profile', 'user'],
  ];
  if (user.role === 'admin') items.push(['admin', 'Admin', 'chart']);
  return (
    <aside className="sidebar">
      <Logo dark />
      <nav aria-label="Main navigation">
        {items.map(([key, label, icon]) => <button key={key} className={page === key ? 'nav-item active' : 'nav-item'} onClick={() => { if (key === 'call') setCallId(newId()); setPage(key); }} aria-label={label} title={label}>
          {icon === 'grid' ? <span className="grid-icon">▦</span> : <Icon name={icon} />}<span>{label}</span>
        </button>)}
      </nav>
      <div className="sidebar-bottom">
        <button className="nav-item" onClick={() => setPage('profile')}><Icon name="settings"/><span>Settings</span></button>
        <button className="nav-item" onClick={() => { localStorage.removeItem('signbridge_token'); localStorage.removeItem('signbridge_user'); setUser(null); setPage('landing'); }}><Icon name="logout"/><span>Log out</span></button>
      </div>
    </aside>
  );
}

function Landing({ setPage }) {
  return (
    <motion.div className="landing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.55 }}>
      <div className="ambient ambient-one"></div><div className="ambient ambient-two"></div>
      <header className="landing-nav"><Logo/><nav><a href="#features">Features</a><a href="#how">How it works</a><a href="#access">Accessibility</a></nav><div><button className="text-button" onClick={() => setPage('login')}>Log in</button><button className="primary small" onClick={() => setPage('register')}>Get started</button></div></header>
      <main>
        <section className="landing-hero">
          <motion.div className="hero-copy" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.75, delay: 0.12 }}>
            <span className="pill"><span>●</span> Real-time accessible communication</span>
            <h1>Every conversation,<br/><em>without barriers.</em></h1>
            <p>Connect through live video with speech captions; isolated-sign captions require a configured trained model.</p>
            <div className="hero-actions"><button className="primary" onClick={() => setPage('register')}>Start a conversation <span>→</span></button><button className="secondary" onClick={() => document.querySelector('#how')?.scrollIntoView({ behavior:'smooth' })}>See how it works</button></div>
            <div className="trust"><div className="avatars"><span>S</span><span>C</span><span>T</span></div><p><strong>Speech · ASL · Captions</strong><br/>one accessible conversation</p></div>
          </motion.div>
          <motion.div className="hero-visual" initial={{ opacity: 0, scale: 0.92, x: 30 }} animate={{ opacity: 1, scale: 1, x: 0 }} transition={{ duration: 0.9, delay: 0.2 }}>
            <div className="orbit orbit-one"></div><div className="orbit orbit-two"></div>
            <div className="video-card">
              <div className="participant-avatar"><div className="avatar-person"><span></span></div><div className="live-label"><i></i> Live</div></div>
              <div className="caption-card"><span className="caption-speaker">Live captions</span><p>“Your captions will appear here during a call.”</p></div>
              <div className="call-controls"><button><Icon name="mic"/></button><button><Icon name="video"/></button><button className="hangup"><Icon name="phone"/></button></div>
            </div>
            <div className="float-tag sign-tag"><Icon name="volume"/><div><b>Hand landmarks</b><span>Trained model required</span></div></div>
            <div className="float-tag live-tag"><span>CC</span><div><b>Live captions</b><span>Real-time transcription</span></div></div>
          </motion.div>
        </section>
        <motion.section className="feature-strip" id="features" initial="hidden" whileInView="visible" viewport={{ once: true, amount: 0.3 }} variants={{ visible: { transition: { staggerChildren: 0.12 } } }}>
          {[['video','Crystal-clear video','Reliable, private conversations','blue'],['hand','ASL recognition','Requires an approved dataset and configured model','coral'],['captions','Live captions','Speech captions during calls','green']].map(([icon,title,text,tone]) => (
            <motion.article key={title} variants={{ hidden:{opacity:0,y:18}, visible:{opacity:1,y:0} }}>
              <div className={`feature-icon ${tone}`}>{icon === 'captions' ? 'CC' : icon === 'hand' ? '✋' : <Icon name="video"/>}</div><div><h3>{title}</h3><p>{text}</p></div>
            </motion.article>
          ))}
        </motion.section>
        <section className="experience-section" id="how">
          <div className="section-heading"><span>HOW IT WORKS</span><h2>One conversation.<br/><em>Every voice heard.</em></h2></div>
          <div className="experience-grid">
            <motion.article whileHover={{ y:-8 }}><b>01</b><div className="process-icon blue"><Icon name="mic"/></div><h3>Speak naturally</h3><p>Your microphone is captured securely and converted into synchronized text with Whisper.</p></motion.article>
            <motion.article whileHover={{ y:-8 }}><b>02</b><div className="process-icon coral">✋</div><h3>Sign with confidence</h3><p>MediaPipe extracts hand landmarks; sign captions require a configured trained model.</p></motion.article>
            <motion.article whileHover={{ y:-8 }}><b>03</b><div className="process-icon green">CC</div><h3>Stay in sync</h3><p>Speech and sign captions appear to every participant at the same moment.</p></motion.article>
          </div>
        </section>
        <section className="access-section" id="access"><div><span>DESIGNED FOR EVERYONE</span><h2>Communication should<br/>feel effortless.</h2></div><div className="access-list"><p>✓ High-contrast, readable captions</p><p>✓ Keyboard-friendly controls</p><p>✓ Clear media permission messages</p><p>✓ Responsive mobile and desktop experience</p></div></section>
      </main>
      <footer className="landing-footer"><Logo/><p>Accessible communication, beautifully connected.</p><div><a href="#features">Features</a><a href="#how">How it works</a><a href="#access">Accessibility</a></div></footer>
    </motion.div>
  );
}

function Auth({ mode, setPage, setUser, redirectPage = 'dashboard' }) {
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (mode === 'forgot') {
      setDone(true);
      setError('');
      try {
        const response = await fetch(`${API}/auth/forgot-password`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: form.get('email') }) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Request failed');
        setError(data.message);
      } catch (requestError) { setError(requestError.message); }
      finally { setDone(false); }
      return;
    }
    if (mode === 'reset') {
      setDone(true);
      setError('');
      if (form.get('password') !== form.get('confirm')) { setError('Passwords do not match.'); setDone(false); return; }
      try {
        const response = await fetch(`${API}/auth/reset-password`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: new URLSearchParams(window.location.search).get('reset'), password: form.get('password') }) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Reset failed');
        setError(data.message);
        setTimeout(() => setPage('login'), 1200);
      } catch (requestError) { setError(requestError.message); }
      finally { setDone(false); }
      return;
    }
    if (mode === 'register' && form.get('password') !== form.get('confirm')) { setError('Passwords do not match.'); return; }
    setDone(true);
    setError('');
    try {
      const body = mode === 'register'
        ? { name: form.get('name'), email: form.get('email'), password: form.get('password'), userType: form.get('userType') || 'hearing' }
        : { email: form.get('email'), password: form.get('password') };
      const response = await fetch(`${API}/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Authentication failed');
      localStorage.setItem('signbridge_token', data.token);
      localStorage.setItem('signbridge_user', JSON.stringify(data.user));
      setUser({ ...data.user, role: data.user.role || 'user' });
      setPage(redirectPage);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setDone(false);
    }
  }
  return (
    <motion.div className="auth-page" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <motion.aside className="auth-brand" initial={{ x: -50, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ duration: 0.65 }}>
        <Logo/><div className="auth-orbs"><i></i><i></i><i></i></div><div className="auth-message"><span className="quote-mark">“</span><blockquote>Communication is a human right, and technology should make that right accessible to everyone.</blockquote><p>SignBridge Accessibility Mission</p></div>
      </motion.aside>
      <motion.main className="auth-form-wrap" initial={{ x: 30, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ duration: 0.65 }}>
        <button className="back-link" onClick={() => setPage('landing')}>← Back to home</button>
        <motion.form className="auth-form" onSubmit={submit} initial={{ y: 18 }} animate={{ y: 0 }}>
          <h1>{mode === 'login' ? 'Welcome back' : mode === 'forgot' ? 'Reset your password' : mode === 'reset' ? 'Choose a new password' : 'Create your account'}</h1>
          <p>{mode === 'login' ? 'Continue your accessible conversations.' : mode === 'forgot' ? 'Enter your registered email address.' : mode === 'reset' ? 'Enter and confirm your new password.' : 'Start communicating without barriers.'}</p>
          {mode === 'register' && <label>Full name<input name="name" required placeholder="Alex Morgan"/></label>}
          <label>Email address<input name="email" type="email" required placeholder="you@example.com"/></label>
          {mode !== 'forgot' && <label>Password<div className="password-input"><input name="password" type={showPassword ? 'text' : 'password'} required minLength="8" placeholder="At least 8 characters"/><button type="button" className="password-toggle" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? 'Hide' : 'Show'}</button></div></label>}
          {(mode === 'register' || mode === 'reset') && <label>Confirm password<input name="confirm" type={showPassword ? 'text' : 'password'} required placeholder="Repeat your password"/></label>}
          {mode === 'register' && <><label>I am a<select name="userType"><option value="hearing">Hearing user</option><option value="deaf">Deaf user</option></select></label><label className="check"><input type="checkbox" required/><span>I agree to the Terms and Privacy Policy</span></label></>}
          {mode === 'login' && <div className="form-row"><label className="check"><input type="checkbox"/><span>Remember me</span></label><button type="button" className="link" onClick={() => setPage('forgot')}>Forgot password?</button></div>}
          {error && <div className="form-error">{error}</div>}
          <button className="primary auth-submit" disabled={done}>{done ? 'Please wait…' : mode === 'login' ? 'Log in' : mode === 'forgot' ? 'Send reset link' : mode === 'reset' ? 'Reset password' : 'Create account'} <span>→</span></button>
          {mode !== 'reset' && <p className="switch">{mode === 'login' ? 'New to SignBridge?' : mode === 'forgot' ? 'Remembered your password?' : 'Already have an account?'} <button type="button" onClick={() => setPage(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'Create account' : 'Log in'}</button></p>}
        </motion.form>
      </motion.main>
    </motion.div>
  );
}

function Dashboard({ setPage, setCallId, user }) {
  const [recent, setRecent] = useState([]);
  const [stats, setStats] = useState(null);
  const [recentLoading, setRecentLoading] = useState(true);
  const [recentError, setRecentError] = useState('');
  const [statsError, setStatsError] = useState('');
  const [signStatus, setSignStatus] = useState({ loading: true, status: '', message: '' });
  const [joinCallId, setJoinCallId] = useState('');
  useEffect(() => {
    let active = true;
    async function loadRecent() {
      try {
        const response = await fetch(`${API}/conversations/history`, { headers: authHeaders() });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Could not load conversation history');
        const conversations = Array.isArray(data) ? data : data?.conversations;
        if (!Array.isArray(conversations)) throw new Error('Conversation history response was invalid');
        if (active) setRecent(conversations.slice(0, 3));
      } catch (error) {
        if (active) setRecentError(error.message);
      } finally {
        if (active) setRecentLoading(false);
      }
    }
    async function loadStats() {
      try {
        const response = await fetch(`${API}/conversations/stats`, { headers: authHeaders() });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Could not load conversation statistics');
        if (active) setStats(data);
      } catch (error) {
        if (active) setStatsError(error.message);
      }
    }
    async function loadSignStatus() {
      try {
        const response = await fetch(`${API}/ai/sign/status`, { headers: authHeaders() });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Could not load ASL model status');
        if (active) setSignStatus({ loading: false, status: data.status, message: data.message });
      } catch (error) {
        if (active) setSignStatus({ loading: false, status: 'UNAVAILABLE', message: error.message });
      }
    }
    loadRecent();
    loadStats();
    loadSignStatus();
    return () => { active = false; };
  }, []);
  const recentCaptions = recent.flatMap(c => c.segments || []).slice(-4).reverse();
  function startCall() {
    const id = newId();
    setCallId(id);
    setPage('call');
  }
  function joinCall(e) {
    e.preventDefault();
    if (!joinCallId.trim()) return;
    setCallId(joinCallId.trim());
    setPage('call');
  }
  return (
    <main className="workspace">
      <header className="workspace-header"><div><p className="overline">OVERVIEW</p><h1>Good morning, {user.name.split(' ')[0]}</h1></div><div className="dashboard-actions"><button className="primary" onClick={startCall}><Icon name="video" size={18}/> Start new call</button></div></header>
      <form className="join-call" onSubmit={joinCall}><input value={joinCallId} onChange={e => setJoinCallId(e.target.value)} placeholder="Enter call ID" aria-label="Enter call ID" required/><button className="secondary" type="submit">Join call</button></form>
      <section className="stats-grid">
        <article className="stat-card"><div className="stat-icon blue"><Icon name="video"/></div><div><span>Total calls</span><strong>{stats ? stats.totalCalls : '—'}</strong><small>{stats ? `${stats.completedCalls} completed` : statsError ? 'Statistics unavailable' : 'Loading…'}</small></div></article>
        <article className="stat-card"><div className="stat-icon green"><Icon name="clock"/></div><div><span>Call time</span><strong>{stats ? `${Math.floor(stats.totalDurationSeconds / 3600)}h ${Math.floor((stats.totalDurationSeconds % 3600) / 60)}m` : '—'}</strong><small>{stats ? 'Across stored calls' : statsError ? 'Statistics unavailable' : 'Loading…'}</small></div></article>
        <article className="stat-card"><div className="stat-icon coral"><Icon name="users"/></div><div><span>Connections</span><strong>{stats ? stats.connections : '—'}</strong><small>{stats ? 'Unique participants' : statsError ? 'Statistics unavailable' : 'Loading…'}</small></div></article>
      </section>
      <section className="asl-readiness" aria-live="polite">
        <span className={`readiness-indicator ${signStatus.status === 'READY' ? 'ready' : signStatus.loading ? 'checking' : 'unavailable'}`}></span>
        <div className="readiness-copy">
          <span>ASL SIGN RECOGNITION</span>
          <strong>{signStatus.loading ? 'Checking model status…' : signStatus.status === 'READY' ? 'Isolated-sign model ready' : signStatus.status === 'MODEL_INVALID' ? 'Model configuration needs attention' : signStatus.status === 'UNAVAILABLE' ? 'Recognition status unavailable' : 'No trained model configured'}</strong>
          <p>{signStatus.message || 'Landmark detection alone is not sign translation.'}</p>
        </div>
        <button className="secondary" onClick={() => setPage('asl-chat')}>Open ASL Chat <span aria-hidden="true">→</span></button>
      </section>
      <section className="dashboard-grid">
        <article className="panel recent"><div className="panel-head"><h2>Recent conversations</h2><button onClick={() => setPage('history')}>View all</button></div>
          {recentLoading ? <p className="dashboard-message" role="status">Loading conversations…</p> : recentError ? <p className="dashboard-message error" role="alert">{recentError}</p> : recent.length ? recent.map(c => <button className="conversation-row" key={c.callId} onClick={() => setPage('history')}><span className="avatar">SB</span><div><strong>{c.callId}</strong><p>{c.segments?.[0]?.text || 'No transcript yet'}</p></div><aside><span>{new Date(c.startedAt).toLocaleDateString()}</span><b>{Math.floor((c.durationSeconds || 0) / 60)} min</b></aside></button>) : <p className="dashboard-message">No conversations yet. Start a call to create one.</p>}
        </article>
        <article className="panel caption-panel"><div className="panel-head"><h2>Recent captions</h2><button onClick={() => setPage('history')}>View all</button></div>
          {recentError ? <p className="dashboard-message error" role="alert">{recentError}</p> : <div className="mini-captions">{recentCaptions.length ? recentCaptions.map((segment, index) => <div key={`${segment.captionId || segment.timestamp}-${index}`}><span className="speaker-dot blue-dot"></span><p><b>{segment.source === 'asl' ? 'ASL' : segment.source === 'chat' ? 'Text' : 'Speech'}</b><br/>{segment.text}</p><time>{new Date(segment.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div>) : <p className="dashboard-message">{recentLoading ? 'Loading captions…' : 'No stored captions yet.'}</p>}</div>}
        </article>
      </section>
    </main>
  );
}

function CallPage({ setPage, callId: joinedCallId, user }) {
  const videoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const peerRef = useRef(null);
  const socketRef = useRef(null);
  const streamRef = useRef(null);
  const signCanvasRef = useRef(null);
  const pendingCandidatesRef = useRef([]);
  const seenCaptionsRef = useRef(new Set());
  const inferenceInFlightRef = useRef(false);
  const lastSignRef = useRef('');
  const [callId] = useState(() => joinedCallId || newId());
  const [mic, setMic] = useState(true);
  const [camera, setCamera] = useState(true);
  const [captions, setCaptions] = useState([]);
  const [caption, setCaption] = useState('');
  const [connection, setConnection] = useState('Connecting');
  const [recognitionStatus, setRecognitionStatus] = useState('Waiting for camera');
  const [mediaError, setMediaError] = useState('');
  const [callError, setCallError] = useState('');
  const [remoteConnected, setRemoteConnected] = useState(false);
  const [remoteAudioBlocked, setRemoteAudioBlocked] = useState(false);
  const [diagnostics, setDiagnostics] = useState(null);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    let disposed = false;
    let localStream;
    let speechTimer;
    let signTimer;
    let durationTimer;
    let makingOffer = false;
    let restarting = false;
    let mediaReady = false;
    let participantPresent = false;
    let queuedOffer = null;
    let lastSpeechText = '';
    let speechTextAt = 0;
    let consecutiveSign = '';
    let consecutiveSignCount = 0;
    let lastEmittedSign = '';
    let noHandWindows = 0;
    let recorder;
    const pendingCandidates = pendingCandidatesRef.current;
    const startedAt = Date.now();
    const fallbackIceServers = [{ urls: (import.meta.env.VITE_STUN_URL || 'stun:stun.l.google.com:19302').split(',') }];
    let iceServers = fallbackIceServers;
    const socket = io(SOCKET_URL, {
      transports: ['polling', 'websocket'],
      auth: { token: localStorage.getItem('signbridge_token') },
      autoConnect: false,
    });
    socketRef.current = socket;

    const addCaption = (entry) => {
      if (!entry?.text) return;
      const id = entry.captionId || `${entry.speaker || 'Participant'}:${entry.timestamp || ''}:${entry.text}`;
      if (seenCaptionsRef.current.has(id)) return;
      seenCaptionsRef.current.add(id);
      setCaptions(values => [...values, { ...entry, captionId: id }].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)).slice(-100));
    };

    const publishCaption = async (source, text) => {
      const normalizedText = text.trim();
      if (!normalizedText) return;
      const timestamp = new Date().toISOString();
      const entry = {
        captionId: newId('caption'),
        speaker: user.name,
        speakerId: user.id || user._id,
        source,
        text: normalizedText,
        timestamp,
        time: new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      };
      addCaption(entry);
      if (socket.connected) socket.emit('caption:publish', { callId, payload: entry });
      try {
        const response = await fetch(`${API}/conversations/${encodeURIComponent(callId)}/segments`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            source,
            text: normalizedText,
            captionId: entry.captionId,
            speakerName: user.name,
            timestamp,
          }),
        });
        if (!response.ok) {
          const data = await response.json();
          throw new Error(data.message || 'Caption could not be saved');
        }
      } catch (error) {
        if (!disposed) setCallError(`Caption could not be saved: ${error.message}`);
      }
    };

    const createPeer = () => {
      if (peerRef.current && peerRef.current.connectionState !== 'closed') return peerRef.current;
      const peer = new RTCPeerConnection({ iceServers });
      peer.onicecandidate = ({ candidate }) => {
        if (candidate && socket.connected) socket.emit('webrtc:ice-candidate', { callId, payload: candidate });
      };
      peer.ontrack = ({ streams, track }) => {
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = streams[0] || new MediaStream([track]);
          remoteVideoRef.current.play().then(() => setRemoteAudioBlocked(false)).catch(() => setRemoteAudioBlocked(true));
        }
        setRemoteConnected(true);
        setConnection('Connected');
      };
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === 'connected') {
          setConnection('Connected');
          restarting = false;
        } else if (peer.connectionState === 'connecting') {
          setConnection('Connecting media');
        } else if (peer.connectionState === 'disconnected') {
          setConnection('Reconnecting');
        } else if (peer.connectionState === 'failed' && !restarting) {
          restarting = true;
          setConnection('Connection lost; retrying');
          peer.restartIce();
          window.setTimeout(async () => {
            if (disposed || peerRef.current !== peer) return;
            try {
              const offer = await peer.createOffer({ iceRestart: true });
              await peer.setLocalDescription(offer);
              if (socket.connected) socket.emit('webrtc:offer', { callId, payload: peer.localDescription });
            } catch (error) {
              setConnection('Unable to reconnect');
              setCallError(`WebRTC reconnection failed: ${error.message}`);
            } finally {
              restarting = false;
            }
          }, 500);
        }
      };
      peerRef.current = peer;
      if (localStream) localStream.getTracks().forEach(track => peer.addTrack(track, localStream));
      return peer;
    };

    const flushCandidates = async (peer) => {
      while (pendingCandidates.length && peer.remoteDescription) {
        const candidate = pendingCandidates.shift();
        await peer.addIceCandidate(candidate);
      }
    };

    const makeOffer = async () => {
      if (!mediaReady || !participantPresent) return;
      const peer = createPeer();
      if (makingOffer || peer.signalingState !== 'stable') return;
      makingOffer = true;
      try {
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        if (socket.connected) socket.emit('webrtc:offer', { callId, payload: peer.localDescription });
      } catch (error) {
        setCallError(`Could not create WebRTC offer: ${error.message}`);
      } finally {
        makingOffer = false;
      }
    };

    const handleOffer = async (payload) => {
      if (!payload) return;
      if (!mediaReady) {
        queuedOffer = payload;
        return;
      }
      const peer = createPeer();
      try {
        if (peer.signalingState === 'have-local-offer') await peer.setLocalDescription({ type: 'rollback' });
        await peer.setRemoteDescription(payload);
        await flushCandidates(peer);
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        if (socket.connected) socket.emit('webrtc:answer', { callId, payload: peer.localDescription });
      } catch (error) {
        setConnection('Signaling error');
        setCallError(`Could not answer WebRTC offer: ${error.message}`);
      }
    };

    const transcribeAudio = async (blob) => {
      if (!blob.size || disposed) return;
      try {
        const form = new FormData();
        form.append('file', blob, 'speech.webm');
        form.append('language', 'en');
        const response = await fetch(`${API}/ai/speech/transcribe`, {
          method: 'POST',
          headers: authHeaders(),
          body: form,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || data.message || 'Speech transcription failed');
        const text = data.text?.trim();
        if (text && (text !== lastSpeechText || Date.now() - speechTextAt > 10000)) {
          lastSpeechText = text;
          speechTextAt = Date.now();
          await publishCaption('speech', text);
        }
      } catch (error) {
        if (!disposed) setCallError(`Speech captions unavailable: ${error.message}`);
      }
    };

    const startSpeechChunk = () => {
      if (disposed || typeof MediaRecorder === 'undefined') return;
      if (!localStream?.getAudioTracks().some(track => track.enabled)) {
        speechTimer = window.setTimeout(startSpeechChunk, 1000);
        return;
      }
      try {
        const audioStream = new MediaStream(localStream.getAudioTracks());
        const options = MediaRecorder.isTypeSupported('audio/webm') ? { mimeType: 'audio/webm' } : undefined;
        recorder = new MediaRecorder(audioStream, options);
        let audioChunk;
        recorder.ondataavailable = ({ data }) => { if (data.size) audioChunk = data; };
        recorder.onstop = async () => {
          if (audioChunk) await transcribeAudio(audioChunk);
          if (!disposed) speechTimer = window.setTimeout(startSpeechChunk, 250);
        };
        recorder.start();
        speechTimer = window.setTimeout(() => {
          if (recorder?.state === 'recording') recorder.stop();
        }, 4000);
      } catch (error) {
        if (!disposed) setCallError(`Microphone transcription could not start: ${error.message}`);
      }
    };

    const requestSignFrame = async () => {
      if (disposed || inferenceInFlightRef.current || !videoRef.current || videoRef.current.readyState < 2 || !localStream?.getVideoTracks().some(track => track.enabled)) return;
      inferenceInFlightRef.current = true;
      try {
        const canvas = signCanvasRef.current || document.createElement('canvas');
        signCanvasRef.current = canvas;
        const imageSequence = await captureAslSequence(
          videoRef.current,
          canvas,
          () => disposed || !localStream?.getVideoTracks().some(track => track.enabled),
          () => {
            if (!disposed) setRecognitionStatus('Camera image is too dark for reliable recognition. Turn on a light and keep your hand centered.');
          },
        );
        if (!imageSequence) return;
        const response = await fetch(`${API}/ai/sign/recognize`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ session_id: callId, image_sequence: imageSequence }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || data.message || 'Sign recognition failed');
        if (data.status === 'INFERRED' && data.prediction) {
          noHandWindows = 0;
          setRecognitionStatus(`Recognized isolated sign: ${data.prediction} (${Math.round(data.confidence * 100)}%)`);
          if (data.prediction === consecutiveSign) consecutiveSignCount += 1;
          else {
            consecutiveSign = data.prediction;
            consecutiveSignCount = 1;
          }
          if (consecutiveSignCount >= 2 && lastEmittedSign !== data.prediction) {
            lastEmittedSign = data.prediction;
            await publishCaption('asl', data.prediction);
            if (!speakRecognizedSign(data.prediction, reason => {
              if (!disposed) setRecognitionStatus(`Sign recognized, but speech output failed: ${reason}`);
            })) {
              setRecognitionStatus(`Recognized isolated sign: ${data.prediction}. Text-to-speech is unavailable in this browser.`);
            }
          }
        } else {
          consecutiveSign = '';
          consecutiveSignCount = 0;
          if (data.frames_with_hands === 0) {
            noHandWindows += 1;
            if (noHandWindows >= 2) lastEmittedSign = '';
          } else {
            noHandWindows = 0;
          }
          setRecognitionStatus(getSignRecognitionStatus(data));
        }
      } catch (error) {
        if (!disposed) setRecognitionStatus(`Recognition unavailable: ${error.message}`);
      } finally {
        inferenceInFlightRef.current = false;
      }
    };

    const initialize = async () => {
      try {
        const configResponse = await fetch(`${API}/webrtc/config`, { headers: authHeaders() });
        const config = await configResponse.json();
        if (!configResponse.ok) throw new Error(config.message || 'Could not load WebRTC configuration');
        iceServers = config.iceServers?.length ? config.iceServers : fallbackIceServers;
        if (!disposed) setDiagnostics(config);
      } catch (error) {
        if (!disposed) {
          setDiagnostics({ stunConfigured: false, turnConfigured: false, credentialMode: 'missing' });
          setCallError(`WebRTC configuration unavailable: ${error.message}`);
        }
      }
      if (disposed) return;

      fetch(`${API}/ai/sign/status`, { headers: authHeaders() })
        .then(async response => {
          const status = await response.json();
          if (!response.ok) throw new Error(status.message || 'Could not load ASL model status');
          if (!disposed) setRecognitionStatus(status.message || status.status);
        })
        .catch(error => {
          if (!disposed) setRecognitionStatus(`ASL model status unavailable: ${error.message}`);
        });
      durationTimer = window.setInterval(() => setDuration(Math.floor((Date.now() - startedAt) / 1000)), 1000);
      socket.on('connect', () => {
        setConnection('Signaling connected');
        socket.emit('call:join', { callId }, async (result) => {
          if (!result?.ok) {
            setConnection('Could not join call');
            setCallError(result?.message || 'The call room is unavailable');
            return;
          }
          if (result.participantCount > 1) setConnection('Connecting media');
          else setConnection('Waiting for participant');
          try {
            const response = await fetch(`${API}/conversations`, {
              method: 'POST',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({ callId, participantIds: [], startedAt: new Date().toISOString() }),
            });
            if (!response.ok) throw new Error((await response.json()).message || 'Could not save conversation');
          } catch (error) {
            if (!disposed) setCallError(`Conversation could not be saved: ${error.message}`);
          }
        });
      });
      socket.on('connect_error', (error) => setConnection(`Signaling unavailable: ${error.message}`));
      socket.on('disconnect', () => setConnection('Signaling disconnected; reconnecting'));
      socket.on('call:user-joined', () => {
        participantPresent = true;
        setRemoteConnected(false);
        setConnection('Participant joined; connecting media');
        makeOffer();
      });
      socket.on('call:user-left', () => {
        participantPresent = false;
        setRemoteConnected(false);
        setConnection('Participant left');
        if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
        peerRef.current?.close();
        peerRef.current = null;
        pendingCandidates.length = 0;
      });
      socket.on('call:error', ({ message } = {}) => setCallError(message || 'Call signaling error'));
      socket.on('webrtc:offer', ({ payload } = {}) => handleOffer(payload));
      socket.on('webrtc:answer', async ({ payload } = {}) => {
        const peer = peerRef.current;
        if (!peer || !payload || peer.signalingState !== 'have-local-offer') return;
        try {
          await peer.setRemoteDescription(payload);
          await flushCandidates(peer);
        } catch (error) {
          setCallError(`Could not apply WebRTC answer: ${error.message}`);
        }
      });
      socket.on('webrtc:ice-candidate', async ({ payload } = {}) => {
        if (!payload) return;
        const peer = createPeer();
        if (!peer.remoteDescription) pendingCandidates.push(payload);
        else {
          try {
            await peer.addIceCandidate(payload);
          } catch (error) {
            setCallError(`Could not apply ICE candidate: ${error.message}`);
          }
        }
      });
      socket.on('caption:publish', ({ payload } = {}) => addCaption(payload));
      socket.connect();

      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaError('Camera and microphone access requires a secure browser context (HTTPS or localhost).');
        return;
      }
      const [videoResult, audioResult] = await Promise.allSettled([
        navigator.mediaDevices.getUserMedia({ video: true, audio: false }),
        navigator.mediaDevices.getUserMedia({ video: false, audio: true }),
      ]);
      if (disposed) {
        [videoResult, audioResult].forEach(result => {
          if (result.status === 'fulfilled') result.value.getTracks().forEach(track => track.stop());
        });
        return;
      }
      const tracks = [];
      if (videoResult.status === 'fulfilled') tracks.push(...videoResult.value.getVideoTracks());
      if (audioResult.status === 'fulfilled') tracks.push(...audioResult.value.getAudioTracks());
      if (!tracks.length) {
        const error = videoResult.status === 'rejected' ? videoResult.reason : audioResult.reason;
        setMediaError(error?.name === 'NotAllowedError' ? 'Camera and microphone permission was denied. Allow access in browser settings and reload.' : `Camera and microphone unavailable: ${error?.message || 'no media devices found'}`);
        setRecognitionStatus('Camera unavailable');
        return;
      }
      localStream = new MediaStream(tracks);
      streamRef.current = localStream;
      if (videoRef.current) videoRef.current.srcObject = localStream;
      if (peerRef.current) localStream.getTracks().forEach(track => peerRef.current.addTrack(track, localStream));
      mediaReady = true;
      if (queuedOffer) {
        const offer = queuedOffer;
        queuedOffer = null;
        handleOffer(offer);
      } else if (participantPresent) makeOffer();
      const mediaIssues = [];
      if (videoResult.status === 'rejected') mediaIssues.push('Camera unavailable');
      if (audioResult.status === 'rejected') mediaIssues.push('Microphone unavailable');
      setMediaError(mediaIssues.join('. '));
      setRecognitionStatus(videoResult.status === 'fulfilled' ? 'Checking supported isolated signs' : 'Camera unavailable');
      startSpeechChunk();
      signTimer = window.setInterval(requestSignFrame, 2500);
    };
    initialize();

    return () => {
      disposed = true;
      window.clearInterval(durationTimer);
      window.clearInterval(signTimer);
      window.clearTimeout(speechTimer);
      if (recorder?.state === 'recording') recorder.stop();
      socket.emit('call:leave', { callId });
      socket.close();
      peerRef.current?.close();
      peerRef.current = null;
      localStream?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
      fetch(`${API}/conversations/${encodeURIComponent(callId)}/end`, {
        method: 'POST',
        headers: authHeaders(),
      }).catch(error => console.error('Could not end conversation:', error));
    };
  }, [callId, user.id, user._id, user.name]);

  function sendCaption(event) {
    event.preventDefault();
    if (!caption.trim()) return;
    setCaption('');
    const socket = socketRef.current;
    if (!socket?.connected) setCallError('Caption saved locally but signaling is disconnected.');
    const timestamp = new Date().toISOString();
    const entry = {
      captionId: newId('caption'),
      speaker: user.name,
      speakerId: user.id || user._id,
      source: 'chat',
      text: caption.trim(),
      timestamp,
      time: new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    };
    if (seenCaptionsRef.current.has(entry.captionId)) return;
    seenCaptionsRef.current.add(entry.captionId);
    setCaptions(values => [...values, entry].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)).slice(-100));
    socket?.emit('caption:publish', { callId, payload: entry });
    fetch(`${API}/conversations/${encodeURIComponent(callId)}/segments`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ source: 'chat', text: entry.text, captionId: entry.captionId, speakerName: user.name, timestamp }),
    }).then(async response => {
      if (!response.ok) throw new Error((await response.json()).message || 'Caption could not be saved');
    }).catch(error => setCallError(`Caption could not be saved: ${error.message}`));
  }

  function toggleTrack(type) {
    const tracks = streamRef.current?.getTracks() || [];
    if (type === 'mic') {
      tracks.filter(track => track.kind === 'audio').forEach(track => { track.enabled = !mic; });
      setMic(value => !value);
    }
    if (type === 'camera') {
      tracks.filter(track => track.kind === 'video').forEach(track => { track.enabled = !camera; });
      setCamera(value => !value);
      if (camera) setRecognitionStatus('Camera paused');
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/call/${encodeURIComponent(callId)}`);
      setCallError('');
    } catch (error) {
      setCallError(`Could not copy invitation link: ${error.message}`);
    }
  }

  async function enableRemoteAudio() {
    try {
      await remoteVideoRef.current?.play();
      setRemoteAudioBlocked(false);
    } catch (error) {
      setCallError(`Remote audio could not start: ${error.message}`);
    }
  }

  return (
    <main className="call-workspace">
      <header className="call-header"><Logo dark/><div className="call-status" title={diagnostics ? `STUN: ${diagnostics.stunConfigured ? 'configured' : 'missing'}; TURN: ${diagnostics.turnConfigured ? 'configured' : 'missing'}; credentials: ${diagnostics.credentialMode}` : 'Loading WebRTC diagnostics'}><span></span> {connection} <i>•</i> {Math.floor(duration / 60)}:{String(duration % 60).padStart(2, '0')} <i>•</i> {callId}</div><div className="call-header-actions"><button className="header-icon" onClick={copyInvite} aria-label="Copy invitation link" title="Copy invitation link">↗</button><button className="header-icon" onClick={() => document.documentElement.requestFullscreen?.()} aria-label="Full screen"><Icon name="expand"/></button></div></header>
      <div className="call-layout">
        <section className="video-area">
          <div className="remote-video"><video ref={remoteVideoRef} autoPlay playsInline/>{!remoteConnected && <div className="remote-person"><div className="person-head"></div><div className="person-body"></div></div>}{remoteAudioBlocked && <button className="audio-enable" onClick={enableRemoteAudio}>Enable participant audio</button>}<span className="speaker-name">{remoteConnected ? 'Participant' : connection === 'Participant left' ? 'Participant left' : 'Waiting for participant'}</span><span className="network">WebRTC</span></div>
          <div className="local-video"><video ref={videoRef} autoPlay muted playsInline/><span>You{!camera ? ' · camera off' : ''}</span></div>
          {mediaError && <p className="media-message" role="status">{mediaError}</p>}
          {callError && <p className="media-message call-error" role="alert">{callError}</p>}
          <div className="floating-caption"><span>Live captions</span><p>{captions.length ? captions[captions.length - 1].text : 'Waiting for speech or ASL recognition.'}</p></div>
          <div className="call-actions"><button className={!mic ? 'control off' : 'control'} onClick={() => toggleTrack('mic')} aria-label={mic ? 'Mute microphone' : 'Unmute microphone'} title={mic ? 'Mute microphone' : 'Unmute microphone'}><Icon name="mic"/></button><button className={!camera ? 'control off' : 'control'} onClick={() => toggleTrack('camera')} aria-label={camera ? 'Turn camera off' : 'Turn camera on'} title={camera ? 'Turn camera off' : 'Turn camera on'}><Icon name="camera"/></button><button className="control end" onClick={() => setPage('dashboard')} aria-label="End call" title="End call"><Icon name="phone"/></button></div>
        </section>
        <aside className="caption-sidebar">
          <div className="side-tabs"><button className="active">Captions</button><button>ASL</button><button>Chat</button></div>
          <div className="live-indicator"><span></span> LIVE CAPTIONS</div>
          <p className="recognition-status" role="status">{recognitionStatus}</p>
          <div className="caption-list">{captions.map(c => <article key={c.captionId}><span className="speaker">{c.speaker} · {c.source === 'asl' ? 'ASL' : c.source === 'speech' ? 'Speech' : 'Chat'}</span><time>{c.time}</time><p>{c.text}</p></article>)}</div>
          <form className="caption-input" onSubmit={sendCaption}><input value={caption} onChange={event => setCaption(event.target.value)} placeholder="Type a caption…" aria-label="Type a caption"/><button aria-label="Send caption">→</button></form>
        </aside>
      </div>
    </main>
  );
}

function ASLChat({ user }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const canvasRef = useRef(null);
  const [chatId] = useState(() => `asl-chat-${user.id || user._id}`);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [cameraRunning, setCameraRunning] = useState(false);
  const [cameraDevices, setCameraDevices] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [cameraStatus, setCameraStatus] = useState('Camera is off');
  const [recognitionStatus, setRecognitionStatus] = useState('Start the camera to check the configured isolated-sign model.');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetch(`${API}/conversations`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ callId: chatId, participantIds: [], startedAt: new Date().toISOString() }),
    }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not open ASL Chat');
      if (active) setMessages(data.segments || []);
    }).catch(requestError => {
      if (active) setError(requestError.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`${API}/ai/sign/status`, { headers: authHeaders() })
      .then(async response => {
        const status = await response.json();
        if (!response.ok) throw new Error(status.message || 'Could not load ASL model status');
        if (active) setRecognitionStatus(status.message || status.status);
      })
      .catch(requestError => {
        if (active) setRecognitionStatus(`ASL model status unavailable: ${requestError.message}`);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!cameraRunning) return undefined;
    let stopped = false;
    let timer;
    let inFlight = false;
    let candidate = '';
    let candidateCount = 0;
    let lastEmitted = '';
    let noHandWindows = 0;
    const processFrame = async () => {
      if (stopped) return;
      if (inFlight || !videoRef.current || videoRef.current.readyState < 2) {
        timer = window.setTimeout(processFrame, 1800);
        return;
      }
      inFlight = true;
      try {
        const canvas = canvasRef.current || document.createElement('canvas');
        canvasRef.current = canvas;
        const imageSequence = await captureAslSequence(
          videoRef.current,
          canvas,
          () => stopped || !cameraRunning,
          () => setRecognitionStatus('Camera image is too dark for reliable recognition. Turn on a light and keep your hand centered.'),
        );
        if (!imageSequence) return;
        const response = await fetch(`${API}/ai/sign/recognize`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ session_id: chatId, image_sequence: imageSequence }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || data.message || 'ASL recognition failed');
        if (data.status === 'INFERRED' && data.prediction) {
          noHandWindows = 0;
          setRecognitionStatus(`Recognized isolated sign: ${data.prediction} (${Math.round(data.confidence * 100)}%)`);
          if (candidate === data.prediction) candidateCount += 1;
          else {
            candidate = data.prediction;
            candidateCount = 1;
          }
          if (candidateCount >= 2 && lastEmitted !== data.prediction) {
            lastEmitted = data.prediction;
            const timestamp = new Date().toISOString();
            const captionId = newId('caption');
            const segment = {
              speaker: user.id || user._id,
              speakerName: user.name,
              source: 'asl',
              text: data.prediction,
              captionId,
              timestamp,
            };
            const saveResponse = await fetch(`${API}/conversations/${encodeURIComponent(chatId)}/segments`, {
              method: 'POST',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify(segment),
            });
            const saved = await saveResponse.json();
            if (!saveResponse.ok) throw new Error(saved.message || 'Recognized sign could not be saved');
            setMessages(values => [...values, segment]);
            if (!speakRecognizedSign(segment.text, reason => {
              if (!stopped) setRecognitionStatus(`Sign recognized, but speech output failed: ${reason}`);
            })) {
              setRecognitionStatus(`Recognized isolated sign: ${segment.text}. Text-to-speech is unavailable in this browser.`);
            }
          }
        } else {
          candidate = '';
          candidateCount = 0;
          if (data.frames_with_hands === 0) {
            noHandWindows += 1;
            if (noHandWindows >= 2) lastEmitted = '';
          } else {
            noHandWindows = 0;
          }
          setRecognitionStatus(getSignRecognitionStatus(data));
        }
      } catch (requestError) {
        setRecognitionStatus(`Recognition unavailable: ${requestError.message}`);
      } finally {
        inFlight = false;
        if (!stopped) timer = window.setTimeout(processFrame, 1800);
      }
    };
    processFrame();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [cameraRunning, chatId, user.id, user._id, user.name]);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  async function startCamera(requestedDeviceId = selectedCameraId) {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraStatus('Camera requires HTTPS or localhost.');
      setError('This browser does not allow camera access in the current context.');
      return;
    }
    try {
      const videoConstraints = {
        width: { ideal: 1280 },
        height: { ideal: 720 },
      };
      if (requestedDeviceId) videoConstraints.deviceId = { exact: requestedDeviceId };
      else videoConstraints.facingMode = { ideal: 'user' };

      let stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false });
      let devices = (await navigator.mediaDevices.enumerateDevices())
        .filter(device => device.kind === 'videoinput');
      let activeDeviceId = stream.getVideoTracks()[0]?.getSettings().deviceId || '';
      const activeDevice = devices.find(device => device.deviceId === activeDeviceId);
      const physicalDevice = devices.find(device => device.deviceId && !isVirtualCamera(device));
      if (!requestedDeviceId && activeDevice && isVirtualCamera(activeDevice) && physicalDevice) {
        stream.getTracks().forEach(track => track.stop());
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            deviceId: { exact: physicalDevice.deviceId },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        activeDeviceId = stream.getVideoTracks()[0]?.getSettings().deviceId || physicalDevice.deviceId;
        devices = (await navigator.mediaDevices.enumerateDevices())
          .filter(device => device.kind === 'videoinput');
      }

      setCameraDevices(devices);
      setSelectedCameraId(activeDeviceId);
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraRunning(true);
      const selectedDevice = devices.find(device => device.deviceId === activeDeviceId);
      setCameraStatus(
        selectedDevice?.label
          ? `Camera is active: ${selectedDevice.label}.`
          : 'Camera is active; processing frames locally before model inference.',
      );
      setRecognitionStatus('Checking for supported isolated signs…');
    } catch (cameraError) {
      setCameraStatus(cameraError.name === 'NotAllowedError' ? 'Camera permission denied.' : 'Camera unavailable.');
      setError(cameraError.name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow camera access in browser settings and try again.'
        : `Could not start the camera: ${cameraError.message}`);
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraRunning(false);
    setCameraStatus('Camera is off');
    setRecognitionStatus('Start the camera to check the configured isolated-sign model.');
  }

  async function sendMessage(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const timestamp = new Date().toISOString();
    const segment = {
      speaker: user.id || user._id,
      speakerName: user.name,
      source: 'chat',
      text,
      captionId: newId('caption'),
      timestamp,
    };
    setError('');
    try {
      const response = await fetch(`${API}/conversations/${encodeURIComponent(chatId)}/segments`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(segment),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Message could not be saved');
      setMessages(values => [...values, segment]);
      setDraft('');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <main className="workspace asl-chat-workspace">
      <header className="workspace-header"><div><p className="overline">ACCESSIBLE COMMUNICATION</p><h1>ASL Chat</h1><p className="asl-chat-intro">Chat with text and optionally check supported isolated signs using your camera.</p></div></header>
      <div className="asl-chat-grid">
        <section className="panel asl-camera-panel">
          <div className="panel-head"><h2>Sign recognition</h2><span className={cameraRunning ? 'camera-status active' : 'camera-status'}>{cameraRunning ? 'Camera on' : 'Camera off'}</span></div>
          <div className="asl-camera-preview">
            <video ref={videoRef} autoPlay muted playsInline aria-label="ASL recognition camera preview"/>
            {!cameraRunning && <div className="camera-placeholder"><span>✋</span><p>Camera preview will appear here</p></div>}
          </div>
          <p className="recognition-status" role="status">{recognitionStatus}</p>
          <p className="camera-detail">{cameraStatus}</p>
          <div className="camera-actions">
            {cameraDevices.length > 1 && (
              <label className="camera-device-picker">
                Camera
                <select
                  aria-label="Camera device"
                  value={selectedCameraId}
                  disabled={cameraRunning}
                  onChange={event => setSelectedCameraId(event.target.value)}
                >
                  {cameraDevices.map((device, index) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {device.label || `Camera ${index + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!cameraRunning
              ? <button className="primary" onClick={() => startCamera()}>Start camera</button>
              : <button className="secondary" onClick={stopCamera}>Stop camera</button>}
            <span>Aim the camera at your hand, not the desk. Use good lighting and keep your palm and fingertips in frame.</span>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
        </section>
        <section className="panel asl-messages-panel">
          <div className="panel-head"><h2>Conversation</h2><span className="conversation-id">{chatId}</span></div>
          <div className="asl-message-list" aria-live="polite">
            {loading && <p className="empty-state">Opening your conversation…</p>}
            {!loading && messages.length === 0 && <p className="empty-state">No messages or recognized signs yet. Start typing or enable your camera.</p>}
            {messages.map((message, index) => <article className={`asl-message ${message.speaker === (user.id || user._id) ? 'own' : ''}`} key={message.captionId || `${message.timestamp}-${index}`}>
              <span>{message.speakerName || user.name} · {message.source === 'asl' ? 'ASL' : 'Text'}</span>
              <p>{message.text}</p>
              <time>{new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
            </article>)}
          </div>
          <form className="asl-compose" onSubmit={sendMessage}><input value={draft} onChange={event => setDraft(event.target.value)} placeholder="Write a message…" aria-label="Write a message"/><button className="primary" type="submit" disabled={!draft.trim() || loading}>Send</button></form>
        </section>
      </div>
    </main>
  );
}

function History({ setPage }) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await fetch(`${API}/conversations/history`, { headers: authHeaders() });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Could not load conversations');
        if (active) setItems(Array.isArray(data) ? data : Array.isArray(data?.conversations) ? data.conversations : []);
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);
  const filtered = items.filter(c => c.callId?.toLowerCase().includes(query.toLowerCase()) || c.segments?.some(s => s.text?.toLowerCase().includes(query.toLowerCase())));
  async function removeConversation(callId) {
    if (!window.confirm('Delete this conversation and its transcript?')) return;
    try {
      const response = await fetch(`${API}/conversations/${encodeURIComponent(callId)}`, { method: 'DELETE', headers: authHeaders() });
      if (!response.ok) throw new Error('Could not delete conversation');
      setItems(v => v.filter(c => c.callId !== callId));
      setSelected(null);
    } catch (requestError) { setError(requestError.message); }
  }
  function downloadTranscript(conversation) {
    const transcript = (conversation.segments || []).map(s => `[${new Date(s.timestamp).toISOString()}] ${s.source}: ${s.text}`).join('\n');
    const url = URL.createObjectURL(new Blob([transcript], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${conversation.callId}-transcript.txt`;
    anchor.click();
    URL.revokeObjectURL(url);
  }
  return (
    <main className="workspace">
      <header className="workspace-header"><div><p className="overline">CALL RECORDS</p><h1>Conversation history</h1></div><button className="secondary" onClick={() => setPage('dashboard')}>← Dashboard</button></header>
      <div className="history-toolbar"><label><Icon name="search"/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search conversations"/></label><select><option>All conversations</option><option>Today</option><option>This week</option></select></div>
      {loading && <section className="history-table"><div className="table-row"><span>Loading conversations…</span></div></section>}
      {!loading && error && <section className="history-table"><div className="table-row"><span>{error}</span></div></section>}
      {!loading && !error && filtered.length === 0 && <section className="history-table"><div className="table-row"><span>No conversations found.</span></div></section>}
      {!loading && filtered.length > 0 && <section className="history-table"><div className="table-head"><span>Conversation</span><span>Date</span><span>Duration</span><span>Status</span><span></span></div>{filtered.map(c => <div className="table-row" key={c.callId}><button className="history-name" onClick={() => setSelected(selected?.callId === c.callId ? null : c)}><span className="avatar">SB</span><b>{c.callId}</b></button><span>{new Date(c.startedAt).toLocaleString()}</span><span>{Math.floor((c.durationSeconds || 0) / 60)}:{String((c.durationSeconds || 0) % 60).padStart(2,'0')}</span><span className="complete">{c.status}</span><div className="history-actions"><button className="header-icon" title="Download transcript" onClick={() => downloadTranscript(c)}><Icon name="download"/></button><button className="header-icon" title="Delete conversation" onClick={() => removeConversation(c.callId)}>×</button></div>{selected?.callId === c.callId && <div className="transcript-details">{(c.segments || []).length ? c.segments.map((s,i) => <p key={i}><b>{s.source}</b>: {s.text}</p>) : <p>No captions stored.</p>}</div>}</div>)}</section>}
    </main>
  );
}

function Profile({ user, setUser }) {
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  async function save(e) { e.preventDefault(); const data = new FormData(e.currentTarget);
    try {
      if (data.get('newPassword')) {
        const passwordResponse = await fetch(`${API}/auth/change-password`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ currentPassword: data.get('currentPassword'), newPassword: data.get('newPassword') }),
        });
        const passwordData = await passwordResponse.json();
        if (!passwordResponse.ok) throw new Error(passwordData.message || 'Could not change password');
      }
      const response = await fetch(`${API}/auth/me`, { method: 'PATCH', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ name: data.get('name'), userType: data.get('userType') }) });
      const updated = await response.json();
      if (!response.ok) throw new Error(updated.message || 'Could not save profile');
      setUser(v => ({ ...v, ...updated }));
      localStorage.setItem('signbridge_user', JSON.stringify(updated));
      setError('');
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (requestError) { setError(requestError.message); }
  }
  return (
    <main className="workspace">
      <header className="workspace-header"><div><p className="overline">ACCOUNT</p><h1>Profile & settings</h1></div></header>
      <div className="profile-layout">
        <aside className="profile-card"><div className="profile-avatar">{user.name.split(' ').map(n => n[0]).join('').slice(0,2)}</div><h2>{user.name}</h2><p>{user.email}</p><span className="role-badge">{user.userType} user</span></aside>
        <section className="settings-panel"><form onSubmit={save}><h2>Personal information</h2><div className="form-grid"><label>Full name<input name="name" defaultValue={user.name}/></label><label>Email address<input name="email" type="email" defaultValue={user.email} disabled/></label><label>User type<select name="userType" defaultValue={user.userType}><option value="hearing">Hearing user</option><option value="deaf">Deaf user</option></select></label></div><h2>Password</h2><div className="form-grid"><label>Current password<input name="currentPassword" type="password" autoComplete="current-password"/></label><label>New password<input name="newPassword" type="password" minLength="8" autoComplete="new-password"/></label></div><h2>Accessibility preferences</h2><label className="toggle-row"><span><b>Live captions</b><small>Always show captions during calls</small></span><input type="checkbox" defaultChecked/><i></i></label><label className="toggle-row"><span><b>High-contrast mode</b><small>Improve text and UI visibility</small></span><input type="checkbox"/><i></i></label>{error && <div className="form-error">{error}</div>}<div className="save-row">{saved && <span className="saved">✓ Changes saved</span>}<button className="primary" type="submit">Save changes</button></div></form></section>
      </div>
    </main>
  );
}

function Admin() {
  const [stats, setStats] = useState({ totalUsers: 0, totalCalls: 0, activeCalls: 0, deafUsers: 0, hearingUsers: 0 });
  const [users, setUsers] = useState([]);
  const [serviceStatus, setServiceStatus] = useState({ api: 'Checking', database: 'Checking', ai: 'Checking', model: 'Checking' });
  const [error, setError] = useState('');
  async function setUserStatus(id, active) {
    try {
      const response = await fetch(`${API}/admin/users/${id}/status`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ active }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not update user status');
      setUsers(values => values.map(user => user._id === id ? { ...user, active } : user));
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    }
  }
  useEffect(() => {
    fetch(`${API}/admin/stats`, { headers: authHeaders() }).then(r => r.ok ? r.json() : null).then(data => data && setStats(data)).catch(() => {});
    fetch(`${API}/admin/users`, { headers: authHeaders() }).then(r => r.ok ? r.json() : []).then(data => setUsers(Array.isArray(data) ? data : [])).catch(() => setUsers([]));
    fetch(`${API}/health`).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'API health check failed');
      setServiceStatus(value => ({ ...value, api: 'Available', database: data.database === 'connected' ? 'Connected' : 'Unavailable' }));
    }).catch(() => setServiceStatus(value => ({ ...value, api: 'Unavailable', database: 'Unavailable' })));
    fetch(`${API}/ai/sign/status`, { headers: authHeaders() }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'AI service health check failed');
      setServiceStatus(value => ({ ...value, ai: 'Available', model: data.model_configured ? 'Configured' : 'Not configured' }));
    }).catch(() => setServiceStatus(value => ({ ...value, ai: 'Unavailable', model: 'Unavailable' })));
  }, []);
  return (
    <main className="workspace">
      <header className="workspace-header"><div><p className="overline">ADMINISTRATION</p><h1>System overview</h1></div></header>
      {error && <p className="form-error" role="alert">{error}</p>}
      <section className="stats-grid admin-stats"><article className="stat-card"><div className="stat-icon blue"><Icon name="users"/></div><div><span>Total users</span><strong>{stats.totalUsers}</strong><small>{stats.deafUsers} deaf • {stats.hearingUsers} hearing</small></div></article><article className="stat-card"><div className="stat-icon green"><Icon name="video"/></div><div><span>Total calls</span><strong>{stats.totalCalls}</strong><small>Stored conversations</small></div></article><article className="stat-card"><div className="stat-icon coral"><Icon name="clock"/></div><div><span>Active calls</span><strong>{stats.activeCalls}</strong><small>Live conversation records</small></div></article></section>
      <section className="dashboard-grid"><article className="panel"><div className="panel-head"><h2>User management</h2></div>{users.length ? users.slice(0,8).map(u => <div className="conversation-row" key={u._id}><span className="avatar">{u.name.split(' ').map(x=>x[0]).join('').slice(0,2)}</span><div><strong>{u.name}</strong><p>{u.userType} user</p></div><aside><span className={u.active === false ? 'inactive-badge' : 'complete'}>{u.active === false ? 'Inactive' : 'Active'}</span><button className="small-status-button" onClick={() => setUserStatus(u._id, u.active === false)}>{u.active === false ? 'Activate' : 'Deactivate'}</button></aside></div>) : <div className="conversation-row"><span>No users available</span></div>}</article><article className="panel"><div className="panel-head"><h2>Service status</h2></div><div className="system-list"><p><span><i className={serviceStatus.api === 'Available' ? 'status-green' : 'status-amber'}></i>API service</span><b>{serviceStatus.api}</b></p><p><span><i className={serviceStatus.database === 'Connected' ? 'status-green' : 'status-amber'}></i>Database</span><b>{serviceStatus.database}</b></p><p><span><i className={serviceStatus.ai === 'Available' ? 'status-green' : 'status-amber'}></i>AI service</span><b>{serviceStatus.ai}</b></p><p><span><i className={serviceStatus.model === 'Configured' ? 'status-green' : 'status-amber'}></i>ASL model</span><b>{serviceStatus.model}</b></p></div></article></section>
    </main>
  );
}

export default function App() {
  const [initialRoute] = useState(routeFromLocation);
  const [page, setPageState] = useState(initialRoute.page);
  const [callId, setCallIdState] = useState(initialRoute.callId);
  const callIdRef = useRef(initialRoute.callId);
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('signbridge_user');
      return saved ? { ...JSON.parse(saved), role: JSON.parse(saved).role || 'user' } : null;
    } catch {
      return null;
    }
  });
  function setCallId(value) {
    callIdRef.current = value;
    setCallIdState(value);
  }
  function setPage(nextPage) {
    setPageState(nextPage);
    if (nextPage === 'call' && !callIdRef.current) setCallId(newId());
    const path = nextPage === 'landing' ? '/' : nextPage === 'call' ? `/call/${encodeURIComponent(callIdRef.current)}` : `/${nextPage}`;
    if (`${window.location.pathname}${window.location.search}` !== path) window.history.pushState({}, '', path);
  }
  useEffect(() => {
    const handlePopState = () => {
      const route = routeFromLocation();
      callIdRef.current = route.callId;
      setCallIdState(route.callId);
      setPageState(route.page);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);
  useEffect(() => { if (user && ['landing', 'login', 'register', 'forgot', 'reset'].includes(page)) setPage('dashboard'); }, [user]);
  useEffect(() => { if (user && page === 'admin' && user.role !== 'admin') setPage('dashboard'); }, [page, user]);
  const activePage = page === 'admin' && user?.role !== 'admin' ? 'dashboard' : page;
  if (!user) {
    if (page === 'landing') return <Landing setPage={setPage}/>;
    if (['login', 'register', 'forgot', 'reset'].includes(page)) return <Auth mode={page} setPage={setPage} setUser={setUser}/>;
    return <Auth mode="login" redirectPage={page} setPage={setPage} setUser={setUser}/>;
  }
  return (
    <AnimatePresence mode="wait">
    <motion.div key={activePage} className={activePage === 'call' ? 'app-shell call-shell' : 'app-shell'} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.28 }}>
      {activePage !== 'call' && <Sidebar page={activePage} setPage={setPage} setCallId={setCallId} user={user} setUser={setUser}/>}
      {activePage === 'dashboard' && <Dashboard setPage={setPage} setCallId={setCallId} user={user}/>}
      {activePage === 'call' && <CallPage setPage={setPage} callId={callId} user={user}/>}
      {activePage === 'asl-chat' && <ASLChat user={user}/>}
      {activePage === 'history' && <History setPage={setPage}/>}
      {activePage === 'profile' && <Profile user={user} setUser={setUser}/>}
      {activePage === 'admin' && <Admin/>}
    </motion.div>
    </AnimatePresence>
  );
}
