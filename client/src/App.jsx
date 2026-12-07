import React, { lazy, Suspense, useEffect, useRef, useState } from "react";
import { GoogleLogin } from "@react-oauth/google";
import { BrowserRouter, Routes, Route, Navigate, Link } from "react-router-dom";
import { api } from "./api.js";

const SecureViewer = lazy(() => import("./components/SecureViewer.jsx"));
const VideoViewer = lazy(() => import("./components/VideoViewer.jsx"));
const MAX_PDF_SIZE = 25 * 1024 * 1024;
const MAX_VIDEO_SIZE = 5 * 1024 * 1024 * 1024 * 1024;

function getSavedTheme() {
  const savedTheme =
    localStorage.getItem("academyTheme") ||
    localStorage.getItem("academyStudentTheme");
  return savedTheme === "dark" ? "dark" : "light";
}

function Brand() {
  return (
    <div className="brand-lockup">
      <img
        className="brand-logo"
        src="/vande-digital-logo.png"
        alt="Vande Digital"
      />
      <div className="brand-label">
        <strong>Academy</strong>
        <span>Notes Portal</span>
      </div>
    </div>
  );
}

function ThemeToggle({ theme, onToggle }) {
  return (
    <button
      type="button"
      className="button-secondary theme-toggle"
      onClick={onToggle}
      aria-pressed={theme === "dark"}
      aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
    >
      <span className="theme-toggle-icon" aria-hidden="true">
        {theme === "dark" ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20.2 15.1A8.5 8.5 0 0 1 8.9 3.8 8.5 8.5 0 1 0 20.2 15.1Z" />
          </svg>
        )}
      </span>
      <span className="theme-toggle-text">
        {theme === "dark" ? "Light theme" : "Dark theme"}
      </span>
    </button>
  );
}

function deviceId() {
  let id = localStorage.getItem("academyDeviceId");
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem("academyDeviceId", id);
  }
  return id;
}

function Login({ setUser, theme, onToggleTheme, sessionNotice, clearSessionNotice }) {
  const [courses, setCourses] = useState([]);
  const [courseId, setCourseId] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    let retryTimeout;
    const loadCourses = async () => {
      try {
        const response = await api.get("/api/courses");
        if (!active) return;
        setCourses(response.data);
        setMessage((current) =>
          current === "API unavailable. Retrying…" ? "" : current,
        );
      } catch {
        if (!active) return;
        setMessage((current) =>
          current && current !== "API unavailable. Retrying…"
            ? current
            : "API unavailable. Retrying…",
        );
        retryTimeout = window.setTimeout(loadCourses, 2000);
      }
    };

    loadCourses();
    return () => {
      active = false;
      window.clearTimeout(retryTimeout);
    };
  }, []);
  async function onSuccess(res) {
    try {
      const r = await api.post("/api/auth/google", {
        credential: res.credential,
        courseId,
        deviceId: deviceId(),
      });
      if (r.data.sessionToken) {
        localStorage.setItem("academySessionToken", r.data.sessionToken);
      } else {
        localStorage.removeItem("academySessionToken");
      }
      setUser(r.data.user);
      clearSessionNotice();
    } catch (e) {
      setMessage(e.response?.data?.message || "Login failed");
    }
  }
  return (
    <main className="card">
      <div className="login-brand-row">
        <Brand />
        <ThemeToggle theme={theme} onToggle={onToggleTheme} />
      </div>
      <h1>Welcome to Vande Digital Academy</h1>
      <p>Google account se login karein.</p>
      <label>Course (new students)</label>
      <select value={courseId} onChange={(e) => setCourseId(e.target.value)}>
        <option value="">Select course</option>
        {courses.map((c) => (
          <option key={c._id} value={c._id}>
            {c.courseName}
          </option>
        ))}
      </select>
      <GoogleLogin
        onSuccess={onSuccess}
        onError={() => setMessage("Google login failed")}
      />
      {sessionNotice && <p className="error">{sessionNotice}</p>}
      {message && <p className="error">{message}</p>}
      <p className="small">
        Existing approved users can log in without selecting a course.
      </p>
    </main>
  );
}
function Dashboard({ user, setUser, theme, onToggleTheme }) {
  const [notes, setNotes] = useState([]);
  const [videos, setVideos] = useState([]);
  const [adminVideos, setAdminVideos] = useState([]);
  const [courses, setCourses] = useState([]);
  const [students, setStudents] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [msg, setMsg] = useState("");
  const [refreshingAdminData, setRefreshingAdminData] = useState(false);
  const [activeNote, setActiveNote] = useState(null);
  const [activeVideo, setActiveVideo] = useState(null);
  const [section, setSection] = useState("overview");
  const [studentCourse, setStudentCourse] = useState("");
  const [courseName, setCourseName] = useState("");
  const [coursePartName, setCoursePartName] = useState("");
  const [coursePartCourseId, setCoursePartCourseId] = useState("");
  const [expandedCourseIds, setExpandedCourseIds] = useState([]);
  const [title, setTitle] = useState("");
  const [coursePartId, setCoursePartId] = useState("");
  const [announcementTitle, setAnnouncementTitle] = useState("");
  const [announcementMessage, setAnnouncementMessage] = useState("");
  const [courseId, setCourseId] = useState("");
  const [pdf, setPdf] = useState(null);
  const [videoFile, setVideoFile] = useState(null);
  const [videoTitle, setVideoTitle] = useState("");
  const [videoCourseId, setVideoCourseId] = useState("");
  const [videoCoursePartId, setVideoCoursePartId] = useState("");
  const [driveStatus, setDriveStatus] = useState(null);
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [videoUploadProgress, setVideoUploadProgress] = useState(0);
  const [resumeVideoUploadId, setResumeVideoUploadId] = useState(
    () => localStorage.getItem("academyDriveVideoUploadId") || "",
  );
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState("");
  const [isDraggingPdf, setIsDraggingPdf] = useState(false);
  const [isUploadingNote, setIsUploadingNote] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [highlightedNoteId, setHighlightedNoteId] = useState("");
  const [notesSearch, setNotesSearch] = useState("");
  const [notesFilterCourseId, setNotesFilterCourseId] = useState("");
  const [notesFilterPartId, setNotesFilterPartId] = useState("");
  const uploadInProgress = useRef(false);
  const [editNote, setEditNote] = useState(null);
  const [editAnnouncement, setEditAnnouncement] = useState(null);
  const [announcementCourse, setAnnouncementCourse] = useState("");
  const [announcementVisible, setAnnouncementVisible] = useState(true);
  const [announcementHighlighted, setAnnouncementHighlighted] = useState(false);
  const load = async () => {
    try {
      const response = await api.get("/api/notes");
      setNotes(response.data);
      return true;
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to load notes");
      return false;
    }
  };
  useEffect(() => {
    if (!pdf) {
      setPdfPreviewUrl("");
      return undefined;
    }
    const previewUrl = URL.createObjectURL(pdf);
    setPdfPreviewUrl(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [pdf]);
  const loadDashboardData = async () => {
    try {
      const { data } = await api.get("/api/dashboard");
      setNotes(data.notes);
      setVideos(data.videos || []);
      setAnnouncements(data.announcements);
      if (user.role === "admin") {
        setStudents(data.students);
        setCourses(data.courses);
      }
      return true;
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to load dashboard data");
      return false;
    }
  };
  async function loadVideoAdminData() {
    const freshRequest = {
      params: { _fresh: Date.now() },
      headers: { "Cache-Control": "no-cache", Pragma: "no-cache" },
    };
    const [videoResult, driveResult] = await Promise.allSettled([
      api.get("/api/admin/videos", freshRequest),
      api.get("/api/admin/drive/status", freshRequest),
    ]);
    let loaded = true;
    if (videoResult.status === "fulfilled") {
      setAdminVideos(videoResult.value.data);
    } else {
      loaded = false;
      setMsg(videoResult.reason.response?.data?.message || "वीडियो सूची लोड नहीं हो सकी");
    }
    if (driveResult.status === "fulfilled") {
      setDriveStatus(driveResult.value.data);
    } else {
      loaded = false;
      setDriveStatus(null);
      setMsg(driveResult.reason.response?.data?.message || "Google Drive की स्थिति लोड नहीं हो सकी");
    }
    return loaded;
  }
  async function refreshAdminData() {
    if (refreshingAdminData) return;
    setRefreshingAdminData(true);
    setMsg("");
    try {
      if (await loadDashboardData()) {
        const videoDataLoaded = user.role !== "admin" || await loadVideoAdminData();
        if (videoDataLoaded) setMsg("Admin panel refreshed successfully");
      }
    } finally {
      setRefreshingAdminData(false);
    }
  }
  useEffect(() => {
    if (user.status === "approved") loadDashboardData();
  }, [user]);
  useEffect(() => {
    if (user.role === "admin" && user.status === "approved") loadVideoAdminData();
  }, [user.role, user.status]);
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("drive");
    if (!result) return;
    setMsg(result === "connected"
      ? "Google Drive जुड़ गया है।"
      : "Google Drive नहीं जुड़ सका। फिर से कोशिश करें।");
    window.history.replaceState({}, "", window.location.pathname);
    if (result === "connected") loadVideoAdminData();
  }, []);
  useEffect(() => {
    if (user.status !== "approved") return undefined;

    let active = true;
    let timeoutId;
    const refreshDashboardData = async () => {
      if (document.visibilityState === "visible") await loadDashboardData();
      if (active) timeoutId = window.setTimeout(refreshDashboardData, 2000);
    };

    timeoutId = window.setTimeout(refreshDashboardData, 2000);
    return () => {
      active = false;
      window.clearTimeout(timeoutId);
    };
  }, [user.role, user.status]);
  if (user.status !== "approved")
    return (
      <main className="card account-status-card">
        <div className="login-brand-row">
          <Brand />
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </div>
        <h2>
          {user.status === "pending"
            ? "Access request pending"
            : `Request ${user.status}`}
        </h2>
        <p>
          {user.status === "pending"
            ? "Your access request has been submitted. Please wait for an administrator to approve your account."
            : user.status === "blocked"
              ? "Your account has been blocked. Please contact the administrator if you believe this is a mistake."
              : "Your access request was not approved. Please contact the administrator for more information."}
        </p>
        {msg && <p className="error">{msg}</p>}
        <button type="button" onClick={() => setUser(null)}>
          Back to homepage
        </button>
      </main>
    );
  async function logout() {
    try {
      await api.post("/api/auth/logout");
      localStorage.removeItem("academySessionToken");
      setUser(null);
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to log out");
    }
  }
  async function refreshStudents() {
    const response = await api.get("/api/admin/students");
    setStudents(response.data);
  }
  async function status(id, status, courseId, coursePartId, coursePartIds) {
    try {
      if (status === "approved" && (!courseId || (courseHasParts(courseId) && !coursePartId))) {
        setMsg("Select both a course and a course part before approval");
        return;
      }
      await api.patch(`/api/admin/students/${id}/status`, {
        status,
        ...(courseId && { courseId }),
        ...(coursePartId && { coursePartId }),
        ...(coursePartIds && { coursePartIds }),
      });
      await refreshStudents();
      setMsg(`Student ${status}`);
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to update student status");
    }
  }
  async function deleteStudent(student) {
    if (!confirm(`Delete the student account for ${student.name}? This cannot be undone.`)) {
      return;
    }
    try {
      await api.delete(`/api/admin/students/${student._id}`);
      await refreshStudents();
      setMsg(`Student ${student.name} deleted`);
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to delete student");
    }
  }
  async function assignCourse(
    id,
    courseId,
    coursePartId = "",
    coursePartIds,
  ) {
    if (!courseId) return;
    try {
      await api.patch(`/api/admin/students/${id}/course`, {
        courseId,
        coursePartId,
        ...(coursePartIds && { coursePartIds }),
      });
      await refreshStudents();
      setMsg("Student course updated");
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to assign course");
    }
  }
  async function createCourse(e) {
    e.preventDefault();
    try {
      await api.post("/api/admin/courses", { courseName });
      setCourseName("");
      await loadDashboardData();
      setMsg("Course added");
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to add course");
    }
  }
  function courseHasParts(id) {
    return (courses.find((course) => course._id === id)?.parts || []).length > 0;
  }
  function courseParts(id) {
    return courses.find((course) => course._id === id)?.parts || [];
  }
  async function addCoursePart(e) {
    e.preventDefault();
    if (!coursePartCourseId) {
      setMsg("Select a course first");
      return;
    }
    try {
      await api.post(`/api/admin/courses/${coursePartCourseId}/parts`, {
        name: coursePartName,
      });
      setCoursePartName("");
      setCoursePartCourseId("");
      await loadDashboardData();
      setMsg("Course part added");
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to add course part");
    }
  }
  async function removeCoursePart(course, part) {
    if (!confirm(`Delete part "${part.name}" from ${course.courseName}?`)) return;
    try {
      await api.delete(`/api/admin/courses/${course._id}/parts/${part._id}`);
      await loadDashboardData();
      setMsg("Course part deleted");
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to delete course part");
    }
  }
  function choosePdf(file) {
    if (!file) return;
    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setPdf(null);
      setMsg("Please choose a PDF file");
      return;
    }
    if (file.size > MAX_PDF_SIZE) {
      setPdf(null);
      setMsg("PDF must be 25 MB or smaller");
      return;
    }
    setPdf(file);
    setMsg("");
  }
  function chooseVideo(file) {
    if (!file) return;
    if (!file.type.startsWith("video/")) {
      setVideoFile(null);
      setMsg("कृपया वीडियो फ़ाइल चुनें");
      return;
    }
    if (file.size <= 0 || file.size > MAX_VIDEO_SIZE) {
      setVideoFile(null);
      setMsg("वीडियो फ़ाइल का आकार मान्य नहीं है");
      return;
    }
    setVideoFile(file);
    setMsg("");
  }
  async function connectDrive() {
    try {
      const { data } = await api.post("/api/admin/drive/connect");
      window.location.assign(data.authorizationUrl);
    } catch (e) {
      setMsg(e.response?.data?.message || "Google Drive कनेक्शन शुरू नहीं हो सका");
    }
  }
  async function disconnectDrive() {
    if (!confirm("Google Drive कनेक्शन हटाएँ? इससे Drive में मौजूद वीडियो डिलीट नहीं होंगे, लेकिन वे चलना बंद कर देंगे।")) return;
    try {
      await api.delete("/api/admin/drive");
      setDriveStatus((status) => ({ ...status, connected: false, email: null }));
      setMsg("Google Drive कनेक्शन हटा दिया गया");
    } catch (e) {
      setMsg(e.response?.data?.message || "Google Drive कनेक्शन नहीं हट सका");
    }
  }
  async function uploadVideo(e) {
    e.preventDefault();
    if (isUploadingVideo || !videoFile ||
        (!resumeVideoUploadId && (!videoTitle.trim() || !videoCourseId))) return;
    setIsUploadingVideo(true);
    setVideoUploadProgress(0);
    let uploadId = resumeVideoUploadId;
    try {
      let uploadStatus = null;
      if (uploadId) {
        try {
          uploadStatus = (await api.get(`/api/admin/videos/uploads/${uploadId}`)).data;
          if (uploadStatus.complete) {
            setAdminVideos((current) => [uploadStatus.video, ...current]);
            localStorage.removeItem("academyDriveVideoUploadId");
            setResumeVideoUploadId("");
            setMsg(`"${uploadStatus.video.title}" वीडियो अपलोड हो गया`);
            setVideoFile(null);
            return;
          }
          if (uploadStatus.originalName !== videoFile.name || uploadStatus.totalBytes !== videoFile.size) {
            throw new Error("जारी रखने के लिए वही वीडियो फ़ाइल चुनें जो पहले चुनी थी");
          }
        } catch (error) {
          if (error.response?.status === 404) {
            uploadId = "";
            localStorage.removeItem("academyDriveVideoUploadId");
            setResumeVideoUploadId("");
          } else {
            throw error;
          }
        }
      }
      if (!uploadId) {
        const { data } = await api.post("/api/admin/videos/uploads", {
          title: videoTitle.trim(),
          courseId: videoCourseId,
          coursePartId: videoCoursePartId,
          originalName: videoFile.name,
          mimeType: videoFile.type,
          size: videoFile.size,
        });
        uploadId = data.uploadId;
        uploadStatus = data;
        localStorage.setItem("academyDriveVideoUploadId", uploadId);
        setResumeVideoUploadId(uploadId);
      }

      let offset = uploadStatus?.uploadedBytes || 0;
      let completedVideo = null;
      let retryCount = 0;
      while (offset < videoFile.size) {
        const chunkSize = uploadStatus?.chunkBytes || 8 * 1024 * 1024;
        const chunk = videoFile.slice(offset, Math.min(offset + chunkSize, videoFile.size));
        try {
          const response = await api.put(
            `/api/admin/videos/uploads/${uploadId}`,
            await chunk.arrayBuffer(),
            {
              headers: {
                "Content-Type": "application/octet-stream",
                "X-Upload-Offset": String(offset),
              },
            },
          );
          if (response.data.complete) {
            completedVideo = response.data.video;
            offset = videoFile.size;
          } else {
            if (response.data.uploadedBytes <= offset || response.data.uploadedBytes > videoFile.size) {
              throw new Error("Google Drive से अपलोड की स्थिति सही नहीं मिली");
            }
            offset = response.data.uploadedBytes;
          }
          retryCount = 0;
        } catch (error) {
          if (error.response?.status === 429) {
            if (retryCount >= 4) throw error;
            retryCount += 1;
            const delay = Math.min(
              60_000,
              Math.max(1_000, Number(error.response.data?.retryAfterSeconds || 60) * 1_000),
            );
            await new Promise((resolve) => window.setTimeout(resolve, delay));
            continue;
          }
          if (retryCount >= 4) throw error;
          retryCount += 1;
          const status = (await api.get(`/api/admin/videos/uploads/${uploadId}`)).data;
          if (status.complete) {
            completedVideo = status.video;
            offset = videoFile.size;
          } else {
            offset = status.uploadedBytes;
          }
        }
        setVideoUploadProgress(Math.min(100, Math.round((offset / videoFile.size) * 100)));
      }
      if (completedVideo) {
        setAdminVideos((current) => [completedVideo, ...current]);
        setVideoTitle("");
        setVideoCourseId("");
        setVideoCoursePartId("");
        setVideoFile(null);
        localStorage.removeItem("academyDriveVideoUploadId");
        setResumeVideoUploadId("");
        setMsg(`"${completedVideo.title}" वीडियो अपलोड हो गया`);
        await loadDashboardData();
      }
    } catch (error) {
      setMsg(error.response?.data?.message || error.message || "वीडियो अपलोड नहीं हो सका");
    } finally {
      setIsUploadingVideo(false);
    }
  }
  async function cancelVideoUpload() {
    if (!resumeVideoUploadId) return;
    try {
      await api.delete(`/api/admin/videos/uploads/${resumeVideoUploadId}`);
      localStorage.removeItem("academyDriveVideoUploadId");
      setResumeVideoUploadId("");
      setVideoUploadProgress(0);
      setMsg("रुका हुआ वीडियो अपलोड हटाया गया");
    } catch (e) {
      setMsg(e.response?.data?.message || "रुका हुआ अपलोड हटाया नहीं जा सका");
    }
  }
  async function toggleVideoPublished(video) {
    try {
      const action = video.isPublished ? "unpublish" : "publish";
      await api.post(`/api/admin/videos/${video._id}/${action}`);
      if (!(await loadVideoAdminData())) return;
      await loadDashboardData();
      setMsg(video.isPublished ? "वीडियो विद्यार्थियों से छिपा दिया गया" : "वीडियो प्रकाशित किया गया");
    } catch (e) {
      setMsg(e.response?.data?.message || "वीडियो की स्थिति नहीं बदली जा सकी");
    }
  }
  async function removeVideo(video) {
    if (!confirm(`"${video.title}" वीडियो को Google Drive से भी हटाएँ?`)) return;
    try {
      await api.delete(`/api/admin/videos/${video._id}`);
      setAdminVideos((current) => current.filter((item) => item._id !== video._id));
      await loadDashboardData();
      setMsg("वीडियो और उसकी Drive फ़ाइल डिलीट कर दी गई");
    } catch (e) {
      setMsg(e.response?.data?.message || "वीडियो डिलीट नहीं हो सका");
    }
  }
  async function upload(e) {
    e.preventDefault();
    if (uploadInProgress.current || !pdf) return;
    uploadInProgress.current = true;
    setIsUploadingNote(true);
    setUploadProgress(0);
    const form = e.currentTarget;
    const fd = new FormData();
    fd.append("title", title);
    fd.append("courseId", courseId);
    fd.append("coursePartId", coursePartId);
    fd.append("pdf", pdf);
    try {
      const response = await api.post("/api/admin/notes", fd, {
        onUploadProgress: (event) => {
          if (event.total) {
            setUploadProgress(Math.round((event.loaded / event.total) * 100));
          }
        },
      });
      setTitle("");
      setCoursePartId("");
      setPdf(null);
      form.reset();
      const notesLoaded = await load();
      if (notesLoaded) {
        setHighlightedNoteId(response.data._id);
        setMsg(
          `Uploaded "${response.data.title}" successfully`,
        );
      }
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to upload notes");
    } finally {
      uploadInProgress.current = false;
      setIsUploadingNote(false);
      setUploadProgress(0);
    }
  }
  async function saveNote(e) {
    e.preventDefault();
    const fd = new FormData();
    fd.append("title", editNote.title);
    fd.append("courseId", editNote.courseId);
    fd.append("coursePartId", editNote.coursePartId || "");
    if (editNote.pdf) fd.append("pdf", editNote.pdf);
    try {
      await api.patch(`/api/admin/notes/${editNote._id}`, fd);
      setEditNote(null);
      setMsg("Note updated");
      await load();
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to update note");
    }
  }
  async function removeNote(n) {
    if (!confirm(`Delete note: ${n.title}?`)) return;
    try {
      await api.delete(`/api/admin/notes/${n._id}`);
      if (highlightedNoteId === n._id) setHighlightedNoteId("");
      await load();
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to delete note");
    }
  }
  async function removeCourse(c) {
    if (
      !confirm(
        `Delete course ${c.courseName}? Only courses without students or notes can be deleted.`,
      )
    )
      return;
    try {
      await api.delete(`/api/admin/courses/${c._id}`);
      await loadDashboardData();
      setMsg("Course deleted");
    } catch (e) {
      setMsg(e.response?.data?.message || "Could not delete course");
    }
  }
  function resetAnnouncementForm() {
    setEditAnnouncement(null);
    setAnnouncementTitle("");
    setAnnouncementMessage("");
    setAnnouncementCourse("");
    setAnnouncementVisible(true);
    setAnnouncementHighlighted(false);
  }
  function startAnnouncementEdit(announcement) {
    setEditAnnouncement(announcement);
    setAnnouncementTitle(announcement.title);
    setAnnouncementMessage(announcement.message);
    setAnnouncementCourse(announcement.courseId?._id || "");
    setAnnouncementVisible(announcement.isVisible);
    setAnnouncementHighlighted(announcement.isHighlighted);
  }
  async function saveAnnouncement(e) {
    e.preventDefault();
    const payload = {
      title: announcementTitle,
      message: announcementMessage,
      courseId: announcementCourse || null,
      isVisible: announcementVisible,
      isHighlighted: announcementHighlighted,
    };
    try {
      if (editAnnouncement) {
        await api.patch(
          `/api/admin/announcements/${editAnnouncement._id}`,
          payload,
        );
        setMsg("Announcement updated");
      } else {
        await api.post("/api/admin/announcements", payload);
        setMsg("Announcement published");
      }
      resetAnnouncementForm();
      await loadDashboardData();
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to save announcement");
    }
  }
  async function toggleAnnouncement(announcement, field) {
    try {
      const response = await api.patch(
        `/api/admin/announcements/${announcement._id}`,
        { [field]: !announcement[field] },
      );
      setAnnouncements((current) =>
        current.map((item) =>
          item._id === announcement._id ? response.data : item,
        ),
      );
      setMsg(field === "isVisible" ? "Visibility updated" : "Highlight updated");
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to update announcement");
    }
  }
  async function removeAnnouncement(announcement) {
    if (!confirm(`Delete announcement "${announcement.title}"?`)) return;
    try {
      await api.delete(`/api/admin/announcements/${announcement._id}`);
      setAnnouncements((current) =>
        current.filter((item) => item._id !== announcement._id),
      );
      setMsg("Announcement deleted");
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to delete announcement");
    }
  }
  async function view(note) {
    setActiveNote(note);
  }
  const filteredStudents = students.filter(
    (student) =>
      !studentCourse || String(student.selectedCourse?._id) === studentCourse,
  );
  const pendingCount = students.filter(
    (student) => student.status === "pending",
  ).length;
  const navigation = [
    ["overview", "Overview"],
    ["students", "Students"],
    ["courses", "Courses"],
    ["notes", "Notes"],
    ["videos", "Videos"],
    ["announcements", "Announcements"],
  ];
  const studentTable = (studentsToShow = filteredStudents) => (
    <div className="table-scroll">
      <table className="admin-table">
        <thead>
          <tr>
            <th>Student</th>
            <th>Course</th>
            <th>Course part</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {studentsToShow.map((student) => (
            <tr key={student._id}>
              <td>
                <strong>{student.name}</strong>
                <span className="table-secondary">{student.email}</span>
              </td>
              <td>
                <select
                  aria-label={`Course for ${student.name}`}
                  value={student.selectedCourse?._id || ""}
                  onChange={(e) => assignCourse(student._id, e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {courses.map((course) => (
                    <option key={course._id} value={course._id}>
                      {course.courseName}
                    </option>
                  ))}
                </select>
              </td>
              <td>
                {(() => {
                  const assignedIds = [
                    ...(student.selectedCourseParts || []).map((id) => String(id)),
                    ...(student.selectedCoursePart
                      ? [String(student.selectedCoursePart)]
                      : []),
                  ];
                  const uniqueIds = [...new Set(assignedIds)];
                  const parts = courseParts(student.selectedCourse?._id);
                  const allPartsSelected =
                    parts.length > 0 &&
                    parts.every((part) => uniqueIds.includes(String(part._id)));
                  return (
                    <div className="student-course-parts">
                      {parts.length > 0 ? (
                        <details className="student-parts-dropdown">
                          <summary aria-label={`Select course parts for ${student.name}`}>
                            Select parts ({uniqueIds.length}/{parts.length})
                          </summary>
                          <div
                            className="student-parts-menu"
                            role="group"
                            aria-label={`Course parts for ${student.name}`}
                          >
                            <label className="student-part-checkbox student-part-select-all">
                              <input
                                type="checkbox"
                                checked={allPartsSelected}
                                onChange={(e) => {
                                  const nextIds = e.target.checked
                                    ? parts.map((part) => String(part._id))
                                    : [];
                                  const currentActivePart = String(
                                    student.selectedCoursePart || "",
                                  );
                                  const activePart = e.target.checked
                                    ? nextIds.includes(currentActivePart)
                                      ? currentActivePart
                                      : nextIds[0] || ""
                                    : "";
                                  assignCourse(
                                    student._id,
                                    student.selectedCourse?._id || "",
                                    activePart,
                                    nextIds,
                                  );
                                }}
                              />
                              <span>Select all</span>
                            </label>
                            {parts.map((part) => {
                              const partId = String(part._id);
                              const selected = uniqueIds.includes(partId);
                              return (
                                <label
                                  className={`student-part-checkbox ${selected ? "selected" : ""}`}
                                  key={part._id}
                                >
                                  <input
                                    type="checkbox"
                                    checked={selected}
                                    onChange={(e) => {
                                      const nextIds = e.target.checked
                                        ? [...new Set([...uniqueIds, partId])]
                                        : uniqueIds.filter((id) => id !== partId);
                                      const activePart =
                                        String(student.selectedCoursePart) === partId &&
                                        !e.target.checked
                                          ? nextIds[0] || ""
                                          : student.selectedCoursePart || nextIds[0] || "";
                                      assignCourse(
                                        student._id,
                                        student.selectedCourse?._id || "",
                                        activePart,
                                        nextIds,
                                      );
                                    }}
                                  />
                                  <span>{part.name}</span>
                                </label>
                              );
                            })}
                          </div>
                        </details>
                      ) : (
                        <span className="table-secondary">No parts available</span>
                      )}
                    </div>
                  );
                })()}
              </td>
              <td>
                <span className={`status-badge status-${student.status}`}>
                  {student.status}
                </span>
              </td>
              <td>
                <div className="table-actions">
                  {student.status !== "approved" && (
                    <button
                      onClick={() =>
                        status(
                          student._id,
                          "approved",
                          student.selectedCourse?._id,
                          student.selectedCoursePart,
                          [
                            ...new Set([
                              ...(student.selectedCourseParts || []).map((id) =>
                                String(id),
                              ),
                              ...(student.selectedCoursePart
                                ? [String(student.selectedCoursePart)]
                                : []),
                            ]),
                          ],
                        )
                      }
                    >
                      Approve
                    </button>
                  )}
                  {student.status !== "blocked" && (
                    <button
                      className="danger"
                      onClick={() => status(student._id, "blocked")}
                    >
                      Block
                    </button>
                  )}
                  <button
                    className="danger"
                    onClick={() => deleteStudent(student)}
                  >
                    Delete
                  </button>
                </div>
              </td>
            </tr>
          ))}
          {studentsToShow.length === 0 && (
            <tr>
              <td colSpan="5" className="empty-row">
                No students found for this course.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
  const courseList = (
    <div className="admin-list">
      {courses.map((course) => {
        const count = students.filter(
          (student) => String(student.selectedCourse?._id) === course._id,
        ).length;
        const expanded = expandedCourseIds.includes(course._id);
        return (
          <div className="course-list-item" key={course._id}>
            <div className="course-list-header">
              <div className="course-list-summary">
                <button
                  type="button"
                  className="course-parts-toggle"
                  aria-expanded={expanded}
                  aria-label={`${expanded ? "Hide" : "Show"} parts for ${course.courseName}`}
                  onClick={() =>
                    setExpandedCourseIds((current) =>
                      expanded
                        ? current.filter((id) => id !== course._id)
                        : [...current, course._id],
                    )
                  }
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d="m6 8 4 4 4-4" />
                  </svg>
                </button>
                <div>
                  <strong>{course.courseName}</strong>
                  <span className="table-secondary">{count} students</span>
                </div>
              </div>
              <div className="table-actions">
                <button
                  className="button-secondary"
                  onClick={() => {
                    setStudentCourse(course._id);
                    setSection("students");
                  }}
                >
                  View students
                </button>
                <button className="danger" onClick={() => removeCourse(course)}>
                  Delete
                </button>
              </div>
            </div>
            {expanded && (
              <div className="course-parts-panel">
                {(course.parts || []).length ? (
                  course.parts.map((part) => (
                    <div className="course-part-row" key={part._id}>
                      <span>{part.name}</span>
                      <button
                        type="button"
                        className="danger"
                        onClick={() => removeCoursePart(course, part)}
                      >
                        Delete
                      </button>
                    </div>
                  ))
                ) : (
                  <span className="table-secondary">No parts added</span>
                )}
              </div>
            )}
          </div>
        );
      })}
      {courses.length === 0 && <p className="empty-row">No courses yet.</p>}
    </div>
  );
  const filteredNotes = notes.filter((note) => {
    const matchesSearch = note.title
      .toLowerCase()
      .includes(notesSearch.trim().toLowerCase());
    const matchesCourse =
      !notesFilterCourseId ||
      String(note.courseId?._id || note.courseId) === notesFilterCourseId;
    const matchesPart =
      !notesFilterPartId ||
      String(note.coursePartId || "") === notesFilterPartId;
    return matchesSearch && matchesCourse && matchesPart;
  });
  const notesList = (
    <div className="admin-list">
      {filteredNotes.map((note) => (
        <div
          className={`admin-list-item ${highlightedNoteId === note._id ? "note-uploaded-highlight" : ""}`}
          key={note._id}
        >
          <div>
            <strong>{note.title}</strong>
            <span className="table-secondary">
              {note.courseId?.courseName || "Course"}
              {note.coursePartId
                ? ` · ${courseParts(note.courseId?._id).find((part) => String(part._id) === String(note.coursePartId))?.name || "Course part"}`
                : " · All parts"}
            </span>
          </div>
          <div className="table-actions">
            <button onClick={() => view(note)}>Open viewer</button>
            <button
              className="button-secondary"
              onClick={() =>
                setEditNote({
                  _id: note._id,
                  title: note.title,
                  courseId: note.courseId?._id || "",
                  coursePartId: note.coursePartId || "",
                  pdf: null,
                })
              }
            >
              Edit
            </button>
            <button className="danger" onClick={() => removeNote(note)}>
              Delete
            </button>
          </div>
        </div>
      ))}
      {filteredNotes.length === 0 && (
        <p className="empty-row">
          {notes.length
            ? "No notes match your search and filters."
            : "No published notes yet."}
        </p>
      )}
      {editNote && (
        <form className="admin-form" onSubmit={saveNote}>
          <h3>Edit note</h3>
          <input
            value={editNote.title}
            onChange={(e) =>
              setEditNote({ ...editNote, title: e.target.value })
            }
            required
          />
          <select
            value={editNote.courseId}
            onChange={(e) =>
              setEditNote({
                ...editNote,
                courseId: e.target.value,
                coursePartId: "",
              })
            }
            required
          >
            <option value="">Select course</option>
            {courses.map((course) => (
              <option key={course._id} value={course._id}>
                {course.courseName}
              </option>
            ))}
          </select>
          <select
            value={editNote.coursePartId || ""}
            onChange={(e) =>
              setEditNote({ ...editNote, coursePartId: e.target.value })
            }
            required={courseHasParts(editNote.courseId)}
          >
            <option value="">
              {courseHasParts(editNote.courseId) ? "Select course part" : "All course parts"}
            </option>
            {courseParts(editNote.courseId).map((part) => (
              <option key={part._id} value={part._id}>
                {part.name}
              </option>
            ))}
          </select>
          <label className="file-input-label">
            Replace PDF (optional)
            <input
              type="file"
              accept="application/pdf"
              onChange={(e) =>
                setEditNote({
                  ...editNote,
                  pdf: e.target.files?.[0] || null,
                })
              }
            />
          </label>
          <button>Save changes</button>
          <button
            type="button"
            className="button-secondary"
            onClick={() => setEditNote(null)}
          >
            Cancel
          </button>
        </form>
      )}
    </div>
  );
  const announcementForm = (
    <form className="announcement-form" onSubmit={saveAnnouncement}>
      <h3>{editAnnouncement ? "Edit announcement" : "New announcement"}</h3>
      <input
        placeholder="Announcement title"
        value={announcementTitle}
        onChange={(e) => setAnnouncementTitle(e.target.value)}
        maxLength={120}
        required
      />
      <textarea
        placeholder="Write the information students should see"
        value={announcementMessage}
        onChange={(e) => setAnnouncementMessage(e.target.value)}
        maxLength={2000}
        rows={4}
        required
      />
      <select
        value={announcementCourse}
        onChange={(e) => setAnnouncementCourse(e.target.value)}
      >
        <option value="">All courses</option>
        {courses.map((course) => (
          <option key={course._id} value={course._id}>
            {course.courseName}
          </option>
        ))}
      </select>
      <div className="checkbox-row">
        <label>
          <input
            type="checkbox"
            checked={announcementVisible}
            onChange={(e) => setAnnouncementVisible(e.target.checked)}
          />
          Visible to students
        </label>
        <label>
          <input
            type="checkbox"
            checked={announcementHighlighted}
            onChange={(e) => setAnnouncementHighlighted(e.target.checked)}
          />
          Highlight announcement
        </label>
      </div>
      <div className="table-actions">
        <button>{editAnnouncement ? "Save changes" : "Publish announcement"}</button>
        {editAnnouncement && (
          <button
            type="button"
            className="button-secondary"
            onClick={resetAnnouncementForm}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
  const announcementList = (
    <div className="admin-list">
      {announcements.map((announcement) => (
        <article className="announcement-card" key={announcement._id}>
          <div className="announcement-heading">
            <div>
              <h3>{announcement.title}</h3>
              <span className="table-secondary">
                {announcement.courseId?.courseName || "All courses"} ·{" "}
                {new Date(announcement.createdAt).toLocaleDateString()}
              </span>
            </div>
            <div className="announcement-flags">
              <span
                className={`status-badge ${announcement.isVisible ? "status-approved" : "status-hidden"}`}
              >
                {announcement.isVisible ? "Visible" : "Hidden"}
              </span>
              {announcement.isHighlighted && (
                <span className="status-badge status-highlighted">Highlighted</span>
              )}
            </div>
          </div>
          <p>{announcement.message}</p>
          <div className="table-actions">
            <button
              className="button-secondary"
              onClick={() => toggleAnnouncement(announcement, "isVisible")}
            >
              {announcement.isVisible ? "Hide" : "Make visible"}
            </button>
            <button
              className="button-secondary"
              onClick={() => toggleAnnouncement(announcement, "isHighlighted")}
            >
              {announcement.isHighlighted ? "Remove highlight" : "Highlight"}
            </button>
            <button onClick={() => startAnnouncementEdit(announcement)}>
              Edit
            </button>
            <button
              className="danger"
              onClick={() => removeAnnouncement(announcement)}
            >
              Delete
            </button>
          </div>
        </article>
      ))}
      {announcements.length === 0 && (
        <p className="empty-row">No announcements created yet.</p>
      )}
    </div>
  );
  if (user.role !== "admin") {
    return (
      <main className="wide student-dashboard">
        <header className="student-header">
          <Brand />
          <div>
            <h1>Welcome, {user.name}</h1>
            <p>{user.selectedCourse?.courseName || user.email}</p>
          </div>
          <div className="student-header-actions">
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            <button
              type="button"
              className="button-secondary student-mobile-logout"
              onClick={logout}
              aria-label="Logout"
              title="Logout"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M10 5H5v14h5v2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5v2Zm7.59 6-3.3-3.29 1.42-1.42L21.42 12l-5.71 5.71-1.42-1.42L17.59 13H9v-2h8.59Z" />
              </svg>
              <span>Logout</span>
            </button>
          </div>
        </header>
        {msg && (
          <div className="admin-message" role="status">
            {msg}
            <button
              type="button"
              className="message-dismiss"
              onClick={() => setMsg("")}
              aria-label="Dismiss message"
            >
              ×
            </button>
          </div>
        )}
        {announcements.length > 0 && (
          <section className="card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Updates</p>
                <h2>Announcements</h2>
              </div>
            </div>
            <div className="student-announcements">
              {announcements.map((announcement) => (
                <article
                  className={`announcement-card ${announcement.isHighlighted ? "is-highlighted" : ""}`}
                  key={announcement._id}
                >
                  <div className="announcement-heading">
                    <h3>{announcement.title}</h3>
                    <span className="table-secondary">
                      {announcement.courseId?.courseName || "All courses"} ·{" "}
                      {new Date(announcement.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <p>{announcement.message}</p>
                </article>
              ))}
            </div>
          </section>
        )}
        {announcements.length === 0 && !msg && (
          <section className="card">
            <p className="empty-row">
              No announcements are currently available for your course.
            </p>
          </section>
        )}
        <section className="card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Your learning materials</p>
              <h2>Notes</h2>
            </div>
          </div>
          {notes.length === 0 ? (
            <p className="empty-row">No notes have been published yet.</p>
          ) : (
            <div className="admin-list">
              {notes.map((note) => (
                <div className="admin-list-item" key={note._id}>
                  <div>
                    <strong>{note.title}</strong>
                    <span className="table-secondary">
                      {note.courseId?.courseName || "Course"}
                      {note.coursePartId
                        ? ` · ${
                            note.courseId?.parts?.find(
                              (part) => String(part._id) === String(note.coursePartId),
                            )?.name || "Course part"
                          }`
                        : " · All parts"}
                    </span>
                  </div>
                  <button onClick={() => view(note)}>Open notes</button>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="card">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Your learning materials</p>
              <h2>Videos</h2>
            </div>
          </div>
          {videos.length === 0 ? (
            <p className="empty-row">अभी आपके कोर्स के लिए कोई वीडियो नहीं है।</p>
          ) : (
            <div className="admin-list">
              {videos.map((video) => (
                <div className="admin-list-item" key={video._id}>
                  <div>
                    <strong>{video.title}</strong>
                    <span className="table-secondary">
                      {video.courseId?.courseName || "कोर्स"}
                      {video.coursePartId
                        ? ` · ${video.courseId?.parts?.find((part) => String(part._id) === String(video.coursePartId))?.name || "कोर्स भाग"}`
                        : " · सभी भाग"}
                    </span>
                  </div>
                  <button type="button" onClick={() => setActiveVideo(video)}>वीडियो चलाएँ</button>
                </div>
              ))}
            </div>
          )}
        </section>
        {activeNote && (
          <Suspense fallback={<p role="status">Loading document viewer…</p>}>
            <SecureViewer
              note={activeNote}
              onClose={() => setActiveNote(null)}
              theme={theme}
              onToggleTheme={onToggleTheme}
            />
          </Suspense>
        )}
        {activeVideo && (
          <Suspense fallback={<p role="status">वीडियो प्लेयर खुल रहा है…</p>}>
            <VideoViewer video={activeVideo} user={user} onClose={() => setActiveVideo(null)} />
          </Suspense>
        )}
      </main>
    );
  }
  return (
    <main className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-mobile-brand-row">
          <Brand />
          <div className="admin-mobile-actions">
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            <button
              type="button"
              className="button-secondary admin-refresh-button"
              onClick={refreshAdminData}
              disabled={refreshingAdminData}
              aria-label="Refresh admin panel"
              title="Refresh admin panel"
            >
              <svg
                className={refreshingAdminData ? "is-spinning" : ""}
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M20 7v5h-5M4 17v-5h5" />
                <path d="M5.6 9a7 7 0 0 1 11.6-2L20 12M4 12l2.8 5a7 7 0 0 0 11.6-2" />
              </svg>
            </button>
            <button
              type="button"
              className="button-secondary admin-mobile-logout"
              onClick={logout}
              aria-label="Logout"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M10 5H5v14h5v2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5v2Zm7.59 6-3.3-3.29 1.42-1.42L21.42 12l-5.71 5.71-1.42-1.42L17.59 13H9v-2h8.59Z" />
              </svg>
            </button>
          </div>
        </div>
        <p className="sidebar-caption">ADMIN WORKSPACE</p>
        <nav aria-label="Admin sections">
          {navigation.map(([id, label]) => (
            <button
              className={`sidebar-link ${section === id ? "active" : ""}`}
              key={id}
              onClick={() => {
                setSection(id);
                setMsg("");
              }}
            >
              <span className="sidebar-indicator" />
              {label}
              {id === "students" && pendingCount > 0 && (
                <span className="sidebar-count">{pendingCount}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-account">
          <strong>{user.name}</strong>
          <span>{user.email}</span>
          <button className="button-secondary" onClick={logout}>
            Logout
          </button>
        </div>
      </aside>
      <div className="admin-main">
        <header className="admin-topbar">
          <div>
            <p className="eyebrow">Vande Digital Academy</p>
            <h1>{navigation.find(([id]) => id === section)?.[1]}</h1>
          </div>
          <Brand />
          <div className="admin-topbar-actions">
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            <button
              type="button"
              className="button-secondary admin-refresh-button"
              onClick={refreshAdminData}
              disabled={refreshingAdminData}
              aria-label="Refresh admin panel"
              title="Refresh admin panel"
            >
              <svg
                className={refreshingAdminData ? "is-spinning" : ""}
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M20 7v5h-5M4 17v-5h5" />
                <path d="M5.6 9a7 7 0 0 1 11.6-2L20 12M4 12l2.8 5a7 7 0 0 0 11.6-2" />
              </svg>
            </button>
          </div>
          <button
            type="button"
            className="button-secondary admin-mobile-logout"
            onClick={logout}
          >
            Logout
          </button>
        </header>
        {msg && (
          <div className="admin-message" role="status">
            {msg}
            <button
              type="button"
              className="message-dismiss"
              onClick={() => setMsg("")}
              aria-label="Dismiss message"
            >
              ×
            </button>
          </div>
        )}
        {section === "overview" && (
          <>
            <section className="admin-stat-grid">
              <article className="admin-stat-card">
                <span>Total students</span>
                <strong>{students.length}</strong>
              </article>
              <article className="admin-stat-card">
                <span>Pending approvals</span>
                <strong>{pendingCount}</strong>
              </article>
              <article className="admin-stat-card">
                <span>Courses</span>
                <strong>{courses.length}</strong>
              </article>
              <article className="admin-stat-card">
                <span>Published notes</span>
                <strong>{notes.length}</strong>
              </article>
            </section>
            <section className="card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Needs attention</p>
                  <h2>Pending students</h2>
                </div>
                <button
                  className="button-secondary"
                  onClick={() => setSection("students")}
                >
                  View all students
                </button>
              </div>
              {students.filter((student) => student.status === "pending").length
                ? studentTable(
                    students.filter((student) => student.status === "pending"),
                  )
                : <p className="empty-row">No pending approvals.</p>}
            </section>
            <section className="card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Student information</p>
                  <h2>Recent announcements</h2>
                </div>
                <button
                  className="button-secondary"
                  onClick={() => setSection("announcements")}
                >
                  Manage announcements
                </button>
              </div>
              {announcementList}
            </section>
          </>
        )}
        {section === "students" && (
          <section className="card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Course-wise student directory</p>
                <h2>Students</h2>
              </div>
              <select
                aria-label="Filter students by course"
                value={studentCourse}
                onChange={(e) => setStudentCourse(e.target.value)}
              >
                <option value="">All courses</option>
                {courses.map((course) => (
                  <option key={course._id} value={course._id}>
                    {course.courseName}
                  </option>
                ))}
              </select>
            </div>
            <p className="table-secondary">
              {filteredStudents.length} student
              {filteredStudents.length === 1 ? "" : "s"}
              {studentCourse
                ? ` in ${courses.find((course) => course._id === studentCourse)?.courseName || "selected course"}`
                : " across all courses"}
            </p>
            {studentTable()}
          </section>
        )}
        {section === "courses" && (
          <section className="card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Manage course catalog</p>
                <h2>Courses</h2>
              </div>
            </div>
            <form className="admin-form" onSubmit={createCourse}>
              <input
                placeholder="New course name"
                value={courseName}
                onChange={(e) => setCourseName(e.target.value)}
                required
              />
              <button>Add course</button>
            </form>
            <form className="admin-form" onSubmit={addCoursePart}>
              <select
                value={coursePartCourseId}
                onChange={(e) => setCoursePartCourseId(e.target.value)}
                required
              >
                <option value="">Choose course for new part</option>
                {courses.map((course) => (
                  <option key={course._id} value={course._id}>
                    {course.courseName}
                  </option>
                ))}
              </select>
              <input
                placeholder="New course part name"
                value={coursePartName}
                onChange={(e) => setCoursePartName(e.target.value)}
                maxLength={100}
                required
              />
              <button>Add part</button>
            </form>
            {courseList}
          </section>
        )}
        {section === "notes" && (
          <>
            <section className="card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Learning materials</p>
                  <h2>Upload PDF notes</h2>
                </div>
              </div>
              <form className="admin-form" onSubmit={upload}>
                <div className="note-upload-fields">
                  <input
                    placeholder="Notes title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                    disabled={isUploadingNote}
                  />
                  <select
                    value={courseId}
                    onChange={(e) => {
                      setCourseId(e.target.value);
                      setCoursePartId("");
                    }}
                    required
                    disabled={isUploadingNote}
                  >
                    <option value="">Choose course</option>
                    {courses.map((course) => (
                      <option value={course._id} key={course._id}>
                        {course.courseName}
                      </option>
                    ))}
                  </select>
                  <select
                    value={coursePartId}
                    onChange={(e) => setCoursePartId(e.target.value)}
                    required={courseHasParts(courseId)}
                    disabled={!courseId || isUploadingNote}
                  >
                    <option value="">
                      {courseHasParts(courseId)
                        ? "Choose course part"
                        : "All parts (no parts configured)"}
                    </option>
                    {courseParts(courseId).map((part) => (
                      <option key={part._id} value={part._id}>
                        {part.name}
                      </option>
                    ))}
                  </select>
                </div>
                {courseId && !courseHasParts(courseId) && (
                  <p className="small note-upload-hint">
                    This course has no parts configured. Add parts in Courses if
                    this PDF should be assigned to a specific part.
                  </p>
                )}
                <label
                  className={`pdf-dropzone ${isDraggingPdf ? "is-dragging" : ""} ${pdf ? "has-file" : ""}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!isUploadingNote) setIsDraggingPdf(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    setIsDraggingPdf(false);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingPdf(false);
                    if (!isUploadingNote) choosePdf(e.dataTransfer.files?.[0]);
                  }}
                >
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => choosePdf(e.target.files?.[0])}
                    required
                    disabled={isUploadingNote}
                    aria-label="Choose PDF to upload"
                  />
                  <span className="pdf-dropzone-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24">
                      <path d="M12 16V4m0 0L7 9m5-5 5 5M5 14v5h14v-5" />
                    </svg>
                  </span>
                  <strong>
                    {isDraggingPdf
                      ? "Drop your PDF here"
                      : pdf
                        ? "Choose a different PDF"
                        : "Drag and drop a PDF here"}
                  </strong>
                  <span className="small">or click to browse · PDF up to 25 MB</span>
                </label>
                {pdf && (
                  <div className="pdf-selected-file">
                    <div>
                      <strong>{pdf.name}</strong>
                      <span className="small">
                        {(pdf.size / (1024 * 1024)).toFixed(2)} MB · PDF
                      </span>
                    </div>
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={() => setPdf(null)}
                      disabled={isUploadingNote}
                    >
                      Remove
                    </button>
                  </div>
                )}
                {pdfPreviewUrl && (
                  <details className="pdf-preview">
                    <summary>Preview first page</summary>
                    <iframe
                      src={`${pdfPreviewUrl}#page=1&toolbar=0`}
                      title={`Preview of ${pdf.name}`}
                    />
                  </details>
                )}
                {isUploadingNote && (
                  <div className="upload-progress" role="status">
                    <div className="upload-progress-copy">
                      <span>Uploading PDF…</span>
                      <span>{uploadProgress}%</span>
                    </div>
                    <progress max="100" value={uploadProgress}>
                      {uploadProgress}%
                    </progress>
                  </div>
                )}
                <p className="small">
                  PDFs upload without compression. Scanned documents are clearest
                  at 150–300 DPI.
                </p>
                <button
                  type="submit"
                  disabled={
                    !pdf ||
                    !title.trim() ||
                    !courseId ||
                    (courseHasParts(courseId) && !coursePartId) ||
                    isUploadingNote
                  }
                >
                  {isUploadingNote ? "Uploading…" : "Upload PDF"}
                </button>
              </form>
            </section>
            <section className="card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Published materials</p>
                  <h2>Notes management</h2>
                </div>
              </div>
              <div className="notes-filters">
                <input
                  type="search"
                  placeholder="Search notes by title"
                  value={notesSearch}
                  onChange={(e) => setNotesSearch(e.target.value)}
                  aria-label="Search notes by title"
                />
                <select
                  value={notesFilterCourseId}
                  onChange={(e) => {
                    setNotesFilterCourseId(e.target.value);
                    setNotesFilterPartId("");
                  }}
                  aria-label="Filter notes by course"
                >
                  <option value="">All courses</option>
                  {courses.map((course) => (
                    <option key={course._id} value={course._id}>
                      {course.courseName}
                    </option>
                  ))}
                </select>
                <select
                  value={notesFilterPartId}
                  onChange={(e) => setNotesFilterPartId(e.target.value)}
                  disabled={!notesFilterCourseId}
                  aria-label="Filter notes by course part"
                >
                  <option value="">All parts</option>
                  {courseParts(notesFilterCourseId).map((part) => (
                    <option key={part._id} value={part._id}>
                      {part.name}
                    </option>
                  ))}
                </select>
                <span className="small">
                  Showing {filteredNotes.length} of {notes.length} notes
                </span>
              </div>
              {notesList}
            </section>
          </>
        )}
        {section === "videos" && (
          <>
            <section className="card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">निजी Google Drive स्टोरेज</p>
                  <h2>Google Drive कनेक्शन</h2>
                </div>
              </div>
              {driveStatus?.connected ? (
                <div className="drive-connection-status">
                  <p>जुड़ा हुआ खाता: <strong>{driveStatus.email}</strong></p>
                  <button type="button" className="button-secondary" onClick={disconnectDrive}>Drive डिस्कनेक्ट करें</button>
                </div>
              ) : (
                <div className="drive-connection-status">
                  <p>{driveStatus?.configured
                    ? "वीडियो निजी Google Drive में रखे जाएँगे।"
                    : "पहले सर्वर की निजी environment settings में Google Drive OAuth की जानकारी भरें।"}</p>
                  <button type="button" onClick={connectDrive} disabled={!driveStatus?.configured}>
                    Google Drive जोड़ें
                  </button>
                </div>
              )}
              <p className="small">Drive की फ़ाइलें सार्वजनिक लिंक से साझा नहीं होंगी। विद्यार्थी की अनुमति जाँचकर सर्वर वीडियो चलाएगा।</p>
            </section>
            <section className="card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">कोर्स की सामग्री</p>
                  <h2>Google Drive पर वीडियो अपलोड करें</h2>
                </div>
              </div>
              {!driveStatus?.connected ? (
                <p className="empty-row">वीडियो अपलोड करने से पहले Google Drive जोड़ें।</p>
              ) : (
                <form className="admin-form" onSubmit={uploadVideo}>
                  <input
                    placeholder="वीडियो का शीर्षक"
                    value={videoTitle}
                    onChange={(e) => setVideoTitle(e.target.value)}
                    maxLength={120}
                    required={!resumeVideoUploadId}
                    disabled={isUploadingVideo}
                  />
                  <select
                    value={videoCourseId}
                    onChange={(e) => {
                      setVideoCourseId(e.target.value);
                      setVideoCoursePartId("");
                    }}
                    required={!resumeVideoUploadId}
                    disabled={isUploadingVideo}
                  >
                    <option value="">कोर्स चुनें</option>
                    {courses.map((course) => <option value={course._id} key={course._id}>{course.courseName}</option>)}
                  </select>
                  <select
                    value={videoCoursePartId}
                    onChange={(e) => setVideoCoursePartId(e.target.value)}
                    required={!resumeVideoUploadId && courseHasParts(videoCourseId)}
                    disabled={!videoCourseId || isUploadingVideo}
                  >
                    <option value="">{courseHasParts(videoCourseId) ? "कोर्स भाग चुनें" : "सभी भाग"}</option>
                    {courseParts(videoCourseId).map((part) => <option key={part._id} value={part._id}>{part.name}</option>)}
                  </select>
                  <label className="file-input-label">
                    वीडियो फ़ाइल
                    <input
                      type="file"
                      accept="video/*"
                      onChange={(e) => chooseVideo(e.target.files?.[0])}
                      required={!resumeVideoUploadId}
                      disabled={isUploadingVideo}
                    />
                  </label>
                  {videoFile && (
                    <p className="small">
                      {videoFile.name} · {(videoFile.size / (1024 * 1024)).toFixed(1)} MB
                    </p>
                  )}
                  {resumeVideoUploadId && (
                    <p className="small">
                      पिछला अपलोड मौजूद है। जारी रखने के लिए वही फ़ाइल चुनें।
                      <button type="button" className="button-secondary" onClick={cancelVideoUpload} disabled={isUploadingVideo}>रुका अपलोड हटाएँ</button>
                    </p>
                  )}
                  {isUploadingVideo && (
                    <div className="upload-progress" role="status">
                      <div className="upload-progress-copy">
                        <span>Google Drive पर अपलोड हो रहा है…</span>
                        <span>{videoUploadProgress}%</span>
                      </div>
                      <progress max="100" value={videoUploadProgress}>{videoUploadProgress}%</progress>
                    </div>
                  )}
                  <p className="small">फ़ाइल छोटे हिस्सों में भेजी जाती है। इंटरनेट रुकने पर वही फ़ाइल चुनकर अपलोड जारी रखें।</p>
                  <button
                    type="submit"
                    disabled={!videoFile ||
                      (!resumeVideoUploadId && (!videoTitle.trim() || !videoCourseId ||
                        (courseHasParts(videoCourseId) && !videoCoursePartId))) || isUploadingVideo}
                  >
                    {isUploadingVideo ? "अपलोड हो रहा है…" : resumeVideoUploadId ? "अपलोड जारी रखें" : "वीडियो अपलोड करें"}
                  </button>
                </form>
              )}
            </section>
            <section className="card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">सभी अपलोड किए गए वीडियो</p>
                  <h2>वीडियो प्रबंधन</h2>
                </div>
              </div>
              {adminVideos.length === 0 ? (
                <p className="empty-row">अभी कोई वीडियो अपलोड नहीं किया गया है।</p>
              ) : (
                <div className="admin-list">
                  {adminVideos.map((video) => (
                    <div className="admin-list-item" key={video._id}>
                      <div>
                        <strong>{video.title}</strong>
                        <span className="table-secondary">
                          {video.courseId?.courseName || "कोर्स"} · {(video.size / (1024 * 1024)).toFixed(1)} MB · {video.isPublished ? "प्रकाशित" : "छिपा हुआ"}
                        </span>
                      </div>
                      <div className="table-actions">
                        {video.isPublished && <button type="button" onClick={() => setActiveVideo(video)}>चलाएँ</button>}
                        <button type="button" className="button-secondary" onClick={() => toggleVideoPublished(video)}>
                          {video.isPublished ? "छिपाएँ" : "प्रकाशित करें"}
                        </button>
                        <button type="button" className="danger" onClick={() => removeVideo(video)}>डिलीट</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
        {section === "announcements" && (
          <>
            <section className="card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Share updates with students</p>
                  <h2>Announcements</h2>
                </div>
              </div>
              {announcementForm}
            </section>
            <section className="card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Visibility and highlights</p>
                  <h2>Published information</h2>
                </div>
              </div>
              {announcementList}
            </section>
          </>
        )}
        {activeNote && (
          <Suspense fallback={<p role="status">Loading document viewer…</p>}>
            <SecureViewer
              note={activeNote}
              onClose={() => setActiveNote(null)}
              theme={theme}
              onToggleTheme={onToggleTheme}
            />
          </Suspense>
        )}
        {activeVideo && (
          <Suspense fallback={<p role="status">वीडियो प्लेयर खुल रहा है…</p>}>
            <VideoViewer video={activeVideo} user={user} onClose={() => setActiveVideo(null)} />
          </Suspense>
        )}
      </div>
    </main>
  );
}
function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [sessionNotice, setSessionNotice] = useState("");
  const [theme, setTheme] = useState(getSavedTheme);
  useEffect(() => {
    document.body.classList.toggle("app-theme-dark", theme === "dark");
    localStorage.setItem("academyTheme", theme);
  }, [theme]);
  function toggleTheme() {
    setTheme((current) => (current === "dark" ? "light" : "dark"));
  }
  useEffect(() => {
    function handleSessionExpired() {
      localStorage.removeItem("academySessionToken");
      setUser(null);
      setSessionNotice("Your session ended or was replaced by a login on another device. Please sign in again.");
    }
    window.addEventListener("academy:session-expired", handleSessionExpired);
    return () => window.removeEventListener("academy:session-expired", handleSessionExpired);
  }, []);
  useEffect(() => {
    api
      .get("/api/auth/me")
      .then((r) => setUser(r.data.user))
      .catch(() => {})
      .finally(() => setChecking(false));
  }, []);
  return (
    <BrowserRouter>
      {checking ? (
        <p className="center">Loading…</p>
      ) : user ? (
        <Dashboard
          user={user}
          setUser={setUser}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      ) : (
        <Login
          setUser={setUser}
          theme={theme}
          onToggleTheme={toggleTheme}
          sessionNotice={sessionNotice}
          clearSessionNotice={() => setSessionNotice("")}
        />
      )}
    </BrowserRouter>
  );
}
export default App;
