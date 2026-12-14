import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { api } from '../api.js';

export default function VideoViewer({ video, onClose }) {
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const [error, setError] = useState('');
  const [quality, setQuality] = useState('auto');

  function changeQuality(nextQuality) {
    setQuality(nextQuality);
    const hls = hlsRef.current;
    if (!hls) return;
    if (nextQuality === 'auto') {
      hls.currentLevel = -1;
      hls.nextLevel = -1;
      return;
    }
    const level = Number(nextQuality);
    hls.currentLevel = level;
    hls.nextLevel = level;
  }

  useEffect(() => {
    const element = videoRef.current;
    if (!element) return undefined;
    const playlist = `${api.defaults.baseURL}/api/videos/${video._id}/master.m3u8`;
    const token = localStorage.getItem('academySessionToken');
    const xhrSetup = (xhr) => {
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    };
    if (Hls.isSupported()) {
      const hls = new Hls({ lowLatencyMode: false, xhrSetup });
      hlsRef.current = hls;
      hls.loadSource(playlist);
      hls.attachMedia(element);
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (!data.fatal) return;
        setError('');
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          hls.startLoad(-1);
          window.setTimeout(() => hls.loadSource(playlist), 1000);
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
          return;
        }
        hls.destroy();
        hlsRef.current = null;
        element.src = `${api.defaults.baseURL}/api/videos/${video._id}/source`;
        element.load();
        if (data.response?.code === 401) setError('Session expired');
      });
    } else if (element.canPlayType('application/vnd.apple.mpegurl')) {
      element.src = playlist;
    } else {
      setError('This browser does not support HLS video playback');
    }
    return () => {
      hlsRef.current?.destroy();
      hlsRef.current = null;
    };
  }, [video._id]);

  return (
    <div className="video-modal" role="dialog" aria-modal="true">
      <div className="video-modal-toolbar">
        <strong>{video.title}</strong>
        <div className="video-quality-controls">
          <label htmlFor="video-quality">Quality</label>
          <select
            id="video-quality"
            value={quality}
            onChange={(event) => changeQuality(event.target.value)}
            disabled={video.status !== 'ready'}
          >
            <option value="auto">Auto</option>
            <option value="0">360p</option>
            <option value="1">720p</option>
            <option value="2">1080p</option>
          </select>
          <button type="button" className="button-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {video.status === 'processing' && <p>Video is being prepared for fast streaming. Please try again shortly.</p>}
      {video.status === 'failed' && <p className="error">Video processing failed.</p>}
      {video.status === 'ready' && (
        <video ref={videoRef} controls controlsList="nodownload" preload="metadata" playsInline />
      )}
    </div>
  );
}
