import React, { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { api } from "../api.js";
import "./SecureViewer.css";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

export default function SecureViewer({
  note,
  onClose,
  theme = "light",
  onToggleTheme,
}) {
  const canvasRef = useRef(null),
    containerRef = useRef(null),
    stageRef = useRef(null);
  const [watermark, setWatermark] = useState(null),
    [pageCount, setPageCount] = useState(0),
    [page, setPage] = useState(1),
    [pageInput, setPageInput] = useState("1"),
    [busy, setBusy] = useState(true),
    [hidden, setHidden] = useState(false),
    [err, setErr] = useState("");
  const [pdf, setPdf] = useState(null);
  const [stageWidth, setStageWidth] = useState(0);
  useEffect(() => {
    let cancelled = false,
      doc = null;
    setBusy(true);
    setErr("");
    setPage(1);
    setPageInput("1");
    setPageCount(0);
    setPdf(null);
    (async () => {
      try {
        const wm = await api.get(`/api/notes/${note._id}/watermark`);
        if (cancelled) return;
        setWatermark(wm.data);
        const res = await api.get(`/api/notes/${note._id}/content`, {
          responseType: "arraybuffer",
        });
        if (cancelled) return;
        doc = await pdfjsLib.getDocument({
          data: new Uint8Array(res.data),
          disableAutoFetch: true,
          disableStream: true,
        }).promise;
        if (cancelled) {
          doc.destroy();
          return;
        }
        setPdf(doc);
        setPageCount(doc.numPages);
        setBusy(false);
      } catch (e) {
        if (!cancelled) {
          setErr(e.response?.data?.message || "Unable to load document");
          setBusy(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      doc?.destroy?.();
    };
  }, [note._id]);
  useEffect(() => setPageInput(String(page)), [page]);
  function jumpToPage(event) {
    event.preventDefault();
    const nextPage = Number(pageInput);
    if (Number.isInteger(nextPage) && nextPage >= 1 && nextPage <= pageCount)
      setPage(nextPage);
  }
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => setStageWidth(stage.clientWidth);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  useEffect(() => {
    if (!pdf || !canvasRef.current || !stageWidth) return;
    let cancelled = false,
      renderTask;
    (async () => {
      try {
        const p = await pdf.getPage(page);
        if (cancelled) return;
        const baseViewport = p.getViewport({ scale: 1 });
        const scale = Math.min(1.6, (stageWidth - 28) / baseViewport.width);
        const viewport = p.getViewport({ scale });
        const outputScale = Math.min(window.devicePixelRatio || 1, 2);
        const canvas = canvasRef.current,
          ctx = canvas.getContext("2d");
        canvas.width = Math.ceil(viewport.width * outputScale);
        canvas.height = Math.ceil(viewport.height * outputScale);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        canvas.style.visibility = "hidden";
        renderTask = p.render({
          canvasContext: ctx,
          viewport,
          transform: [outputScale, 0, 0, outputScale, 0, 0],
        });
        await renderTask.promise;
        if (!cancelled) {
          canvas.style.visibility = "visible";
        }
      } catch (e) {
        if (!cancelled && e.name !== "RenderingCancelledException")
          setErr("Rendering failed");
      }
    })();
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pdf, page, stageWidth]);
  useEffect(() => {
    const onVisibility = () =>
      setHidden(document.visibilityState !== "visible");
    const onKey = (e) => {
      if (
        ["PrintScreen", "F12"].includes(e.key) ||
        ((e.ctrlKey || e.metaKey) &&
          ["s", "p", "u"].includes(e.key.toLowerCase()))
      ) {
        e.preventDefault();
        setHidden(true);
        setTimeout(() => setHidden(false), 1200);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("keydown", onKey);
    const onContext = (e) => e.preventDefault();
    containerRef.current?.addEventListener("contextmenu", onContext);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("keydown", onKey);
      containerRef.current?.removeEventListener("contextmenu", onContext);
    };
  }, []);
  return (
    <div
      className="sv-modal"
      ref={containerRef}
      role="dialog"
      aria-modal="true"
    >
      <div className="sv-toolbar">
        <strong>{note.title}</strong>
        <div>
          {onToggleTheme && (
            <button className="sv-theme-toggle" onClick={onToggleTheme}>
              {theme === "dark" ? "Light theme" : "Dark theme"}
            </button>
          )}
          <button
            className="sv-nav-button"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            Prev
          </button>
          <form className="sv-page-nav" onSubmit={jumpToPage}>
            <label htmlFor="sv-page-number">Page</label>
            <input
              id="sv-page-number"
              className="sv-page-input"
              type="number"
              min="1"
              max={pageCount || undefined}
              step="1"
              required
              value={pageInput}
              disabled={!pageCount}
              onChange={(event) => setPageInput(event.target.value)}
            />
            <span>of {pageCount || "—"}</span>
            <button type="submit" disabled={!pageCount}>
              Go
            </button>
          </form>
          <button
            className="sv-nav-button"
            disabled={page >= pageCount}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
          <button className="sv-close" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      {busy && <p>Loading document…</p>}
      {err && <p className="sv-error">{err}</p>}
      <div className="sv-stage" ref={stageRef}>
        {hidden && (
          <div className="sv-blur">
            <strong>Viewer paused</strong>
            <span>Return to the document window.</span>
          </div>
        )}
        <div className="sv-page">
          <canvas ref={canvasRef} className="sv-canvas" />
          {watermark && (
            <div className="sv-watermarks" aria-hidden="true">
              {Array.from({ length: 12 }, (_, i) => (
                <span key={i}>
                  {watermark.name}
                  <br />
                  {watermark.email}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      <p className="sv-foot">
        Personalized viewer. Sharing or capturing this content is prohibited.
        Watermarks may be used to identify leaked copies.
      </p>
    </div>
  );
}
