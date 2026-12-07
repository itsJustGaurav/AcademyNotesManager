import { useEffect, useState } from 'react';
import { api } from '../api.js';

export default function VideoViewer({ video, onClose, user }) {
  const [streamUrl, setStreamUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.get(`/api/videos/${video._id}/playback`)
      .then(({ data }) => {
        if (!cancelled) setStreamUrl(`${api.defaults.baseURL}${data.streamUrl}`);
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError.response?.data?.message || 'वीडियो नहीं चल सका।');
      });
    return () => { cancelled = true; };
  }, [video._id]);

  return (
    <div className="video-viewer-backdrop" role="dialog" aria-modal="true" aria-label={video.title}>
      <section className="video-viewer">
        <div className="video-viewer-heading">
          <strong>{video.title}</strong>
          <button type="button" className="button-secondary" onClick={onClose}>बंद करें</button>
        </div>
        {error && <p className="error">{error}</p>}
        {!error && !streamUrl && <p role="status">वीडियो तैयार हो रहा है…</p>}
        {streamUrl && (
          <div className="video-player-wrap">
            <video
              controls
              playsInline
              controlsList="nodownload"
              disablePictureInPicture
              preload="metadata"
              src={streamUrl}
              onError={() => setError('वीडियो लोड नहीं हुआ। पेज रीफ़्रेश करके फिर कोशिश करें।')}
            />
            <div className="video-watermark" aria-hidden="true">
              {user.name} · {user.email}
            </div>
          </div>
        )}
        <p className="small">यह निजी पाठ्य-सामग्री है। वीडियो चलाने के लिए आपका खाता और कोर्स अनुमति जाँची जाती है।</p>
      </section>
    </div>
  );
}
