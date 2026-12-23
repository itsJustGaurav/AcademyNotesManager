import React, { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useGoogleLogin } from "@react-oauth/google";
import { BrowserRouter, Routes, Route, Navigate, Link } from "react-router-dom";
import { api, apiConfigError } from "./api.js";

const SecureViewer = lazy(() => import("./components/SecureViewer.jsx"));
const VideoViewer = lazy(() => import("./components/VideoViewer.jsx"));
const MAX_PDF_SIZE = 25 * 1024 * 1024;
const MAX_VIDEO_SIZE = 5 * 1024 * 1024 * 1024;

function sortByTitle(items) {
  return [...(items || [])].sort((a, b) =>
    String(a.title || "").localeCompare(
      String(b.title || ""),
      undefined,
      { numeric: true, sensitivity: "base" },
    ),
  );
}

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
      aria-label={
        theme === "dark" ? "Switch to light theme" : "Switch to dark theme"
      }
    >
      <span className="theme-toggle-icon" aria-hidden="true">
        {theme === "dark" ? (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
          </svg>
        ) : (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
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

function Login({
  setUser,
  sessionNotice,
  clearSessionNotice,
}) {
  const [courses, setCourses] = useState([]);
  const [courseId, setCourseId] = useState("");
  const [message, setMessage] = useState("");
  const googleLogin = useGoogleLogin({
    scope: "openid email profile",
    onSuccess: (response) => {
      void onSuccess(response.access_token);
    },
    onError: () =>
      setMessage(
        "Google sign-in did not complete. Check the popup and OAuth client configuration.",
      ),
  });
  useEffect(() => {
    let active = true;
    let retryTimeout;
    let retryAttempt = 0;
    const loadCourses = async () => {
      try {
        const response = await api.get("/api/courses");
        if (!active) return;
        retryAttempt = 0;
        setCourses(response.data);
        setMessage((current) =>
          current === "API unavailable. Retrying…" ? "" : current,
        );
      } catch (error) {
        if (!active) return;
        setMessage((current) =>
          current && current !== "API unavailable. Retrying…"
            ? current
            : "API unavailable. Retrying…",
        );
        const backoffDelay = Math.min(30_000, 2000 * 2 ** retryAttempt);
        retryAttempt = Math.min(retryAttempt + 1, 4);
        const retryAfter = error.response?.headers?.["retry-after"];
        const retryAfterSeconds = Number(retryAfter);
        const retryAfterDelay = Number.isFinite(retryAfterSeconds)
          ? retryAfterSeconds * 1000
          : retryAfter
            ? Math.max(0, Date.parse(retryAfter) - Date.now())
            : 0;
        retryTimeout = window.setTimeout(
          loadCourses,
          Math.max(backoffDelay, retryAfterDelay || 0),
        );
      }
    };

    loadCourses();
    return () => {
      active = false;
      window.clearTimeout(retryTimeout);
    };
  }, []);
  async function onSuccess(accessToken) {
    try {
      const r = await api.post("/api/auth/google", {
        accessToken,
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
      const responseMessage = e.response?.data?.message;
      setMessage(
        responseMessage ||
          (e.request
            ? "Unable to reach the login server. Check the API URL and server CORS settings."
            : e.message || "Login failed"),
      );
    }
  }
  return (
    <main className="login-page">
      <section className="login-panel card" aria-label="Sign in">
        <div className="login-panel-brand">
          <Brand />
        </div>
        <div className="login-panel-heading">
          <h2>Login to Your Account</h2>
          <p>Enter your details to continue</p>
        </div>
        <label className="login-course-label" htmlFor="login-course">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m2 9 10-5 10 5-10 5L2 9Zm4 2v5c3.5 2.7 8.5 2.7 12 0v-5m4-2v6" />
          </svg>
          Course
        </label>
        <div className="login-course-control">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m2 9 10-5 10 5-10 5L2 9Zm4 2v5c3.5 2.7 8.5 2.7 12 0v-5m4-2v6" />
          </svg>
          <select
            id="login-course"
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
          >
            <option value="">Select course</option>
            {courses.map((c) => (
              <option key={c._id} value={c._id}>
                {c.courseName}
              </option>
            ))}
          </select>
        </div>
        <div className="login-google">
          <p className="small">
            <span className="login-google-mark" aria-hidden="true">
              G
            </span>
            Sign in with Google
          </p>
          <div className="login-google-button-container">
            <button
              className="login-google-button"
              type="button"
              onClick={() => googleLogin()}
            >
              Continue with Google
            </button>
          </div>
        </div>
        {sessionNotice && <p className="error">{sessionNotice}</p>}
        {message && <p className="error">{message}</p>}
        <div className="login-divider" aria-hidden="true">
          <span>OR</span>
        </div>
        <p className="small login-approved-note">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2 4 5v6c0 5 3.4 9.2 8 11 4.6-1.8 8-6 8-11V5l-8-3Z" />
            <path d="m8.5 12 2.2 2.2 4.8-5" />
          </svg>
          Existing approved users can log in without selecting a course.
        </p>
      </section>
    </main>
  );
}
function Dashboard({ user, setUser, theme, onToggleTheme }) {
  const [notes, setNotes] = useState([]);
  const [videos, setVideos] = useState([]);
  const [courses, setCourses] = useState([]);
  const [students, setStudents] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [msg, setMsg] = useState("");
  const [refreshingAdminData, setRefreshingAdminData] = useState(false);
  const [activeNote, setActiveNote] = useState(null);
  const [activeVideo, setActiveVideo] = useState(null);
  const [videoFile, setVideoFile] = useState(null);
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [section, setSection] = useState("overview");
  const [studentSection, setStudentSection] = useState("notes");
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
  const [editVideo, setEditVideo] = useState(null);
  const [editCourse, setEditCourse] = useState(null);
  const [editCoursePart, setEditCoursePart] = useState(null);
  const [editAnnouncement, setEditAnnouncement] = useState(null);
  const [announcementCourse, setAnnouncementCourse] = useState("");
  const [announcementVisible, setAnnouncementVisible] = useState(true);
  const [announcementHighlighted, setAnnouncementHighlighted] = useState(false);
  const load = async () => {
    try {
      const [notesResponse, videosResponse] = await Promise.all([
        api.get("/api/notes"),
        api.get("/api/videos"),
      ]);
      const availableNotes = sortByTitle(notesResponse.data);
      const availableVideos = sortByTitle(videosResponse.data);
      setNotes(availableNotes);
      setVideos(availableVideos);
      setActiveNote((current) =>
        current && availableNotes.some((note) => note._id === current._id)
          ? current
          : null,
      );
      setActiveVideo((current) =>
        current && availableVideos.some((video) => video._id === current._id)
          ? current
          : null,
      );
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
      const availableNotes = sortByTitle(data.notes);
      const availableVideos = sortByTitle(data.videos);
      setNotes(availableNotes);
      setVideos(availableVideos);
      setActiveNote((current) =>
        current && availableNotes.some((note) => note._id === current._id)
          ? current
          : null,
      );
      setActiveVideo((current) =>
        current && availableVideos.some((video) => video._id === current._id)
          ? current
          : null,
      );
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
  async function refreshAdminData() {
    if (refreshingAdminData) return;
    setRefreshingAdminData(true);
    setMsg("");
    try {
      if (await loadDashboardData())
        setMsg("Admin panel refreshed successfully");
    } finally {
      setRefreshingAdminData(false);
    }
  }
  useEffect(() => {
    if (user.status === "approved") loadDashboardData();
  }, [user]);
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
  useEffect(() => {
    if (user.status !== "approved" || user.role !== "admin") return undefined;

    const eventSource = new EventSource(
      `${api.defaults.baseURL}/api/admin/videos/progress`,
      { withCredentials: true },
    );
    eventSource.onmessage = (event) => {
      try {
        const progressVideos = JSON.parse(event.data);
        setVideos(sortByTitle(progressVideos));
      } catch (error) {
        console.error("[video progress] Invalid progress update", error);
      }
    };

    return () => eventSource.close();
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
      if (
        status === "approved" &&
        (!courseId || (courseHasParts(courseId) && !coursePartId))
      ) {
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
    if (
      !confirm(
        `Delete the student account for ${student.name}? This cannot be undone.`,
      )
    ) {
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
  async function assignCourse(id, courseId, coursePartId = "", coursePartIds) {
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
  async function saveCourse(e) {
    e.preventDefault();
    try {
      await api.patch(`/api/admin/courses/${editCourse._id}`, {
        courseName: editCourse.courseName,
        description: editCourse.description,
        notesDurationDays:
          editCourse.notesDurationDays === "" ? null : Number(editCourse.notesDurationDays),
        hideNotesAfterDuration: editCourse.hideNotesAfterDuration,
        videosDurationDays:
          editCourse.videosDurationDays === "" ? null : Number(editCourse.videosDurationDays),
        hideVideosAfterDuration: editCourse.hideVideosAfterDuration,
      });
      setEditCourse(null);
      await loadDashboardData();
      setMsg("Course details updated");
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to update course");
    }
  }
  async function saveCoursePart(e) {
    e.preventDefault();
    try {
      await api.patch(
        `/api/admin/courses/${editCoursePart.courseId}/parts/${editCoursePart.partId}`,
        { name: editCoursePart.name },
      );
      setEditCoursePart(null);
      await loadDashboardData();
      setMsg("Course part updated");
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to update course part");
    }
  }
  function courseHasParts(id) {
    return (
      (courses.find((course) => course._id === id)?.parts || []).length > 0
    );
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
    if (!confirm(`Delete part "${part.name}" from ${course.courseName}?`))
      return;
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
        setMsg(`Uploaded "${response.data.title}" successfully`);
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
      setMsg(
        field === "isVisible" ? "Visibility updated" : "Highlight updated",
      );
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
  function chooseVideo(file) {
    if (!file) return;
    if (file.size > MAX_VIDEO_SIZE) {
      setVideoFile(null);
      setMsg("Video must be 5 GB or smaller");
      return;
    }
    setVideoFile(file);
    setMsg("");
  }
  async function uploadVideo(e) {
    e.preventDefault();
    if (!videoFile || isUploadingVideo) return;
    setIsUploadingVideo(true);
    setUploadProgress(0);
    let uploadStage = "preparing upload";
    try {
      const chunkSize = 4 * 1024 * 1024;
      const uploadId = crypto.randomUUID();
      const chunkCount = Math.ceil(videoFile.size / chunkSize);

      for (let chunkIndex = 0; chunkIndex < chunkCount; chunkIndex += 1) {
        uploadStage = `uploading chunk ${chunkIndex + 1} of ${chunkCount}`;
        const start = chunkIndex * chunkSize;
        const chunk = videoFile.slice(start, Math.min(start + chunkSize, videoFile.size));
        const fd = new FormData();
        fd.append("uploadId", uploadId);
        fd.append("chunkIndex", String(chunkIndex));
        fd.append("chunkCount", String(chunkCount));
        fd.append("chunk", chunk, `chunk-${chunkIndex}`);
        for (let attempt = 0; ; attempt += 1) {
          try {
            await api.post(
              `/api/admin/videos/chunks?uploadId=${encodeURIComponent(uploadId)}`,
              fd,
              { timeout: 120000 },
            );
            break;
          } catch (error) {
            const status = error.response?.status;
            const retryable = !error.response || status >= 500;
            if (!retryable || attempt >= 2) throw error;
            await new Promise((resolve) =>
              window.setTimeout(resolve, 1000 * 2 ** attempt),
            );
          }
        }
        setUploadProgress(Math.round(((chunkIndex + 1) / chunkCount) * 100));
      }

      uploadStage = "finalizing the upload";
      setMsg("Finalizing upload. Large videos may take a few minutes to assemble.");
      await api.post(
        "/api/admin/videos/complete",
        {
          uploadId,
          chunkCount,
          title,
          courseId,
          coursePartId,
          fileName: videoFile.name,
        },
        { timeout: 15 * 60 * 1000 },
      );
      setTitle("");
      setCoursePartId("");
      setVideoFile(null);
      await loadDashboardData();
      setMsg("Video uploaded. HLS streaming is being prepared.");
    } catch (error) {
      const detail = error.response?.data?.message || error.message || "Unknown upload error";
      const status = error.response?.status ? ` (HTTP ${error.response.status})` : "";
      console.error("[video upload] Failed", {
        stage: uploadStage,
        status: error.response?.status,
        code: error.code,
        message: detail,
      });
      setMsg(`Video upload failed while ${uploadStage}${status}: ${detail}`);
    } finally {
      setIsUploadingVideo(false);
      setUploadProgress(0);
    }
  }
  async function removeVideo(video) {
    if (!confirm(`Delete video: ${video.title}?`)) return;
    try {
      await api.delete(`/api/admin/videos/${video._id}`);
      await loadDashboardData();
      setMsg("Video deleted");
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to delete video");
    }
  }
  async function retryVideo(video) {
    try {
      const { data } = await api.post(`/api/admin/videos/${video._id}/retry`);
      setVideos((current) =>
        current.map((item) =>
          item._id === video._id ? data : item,
        ),
      );
      await loadDashboardData();
      setMsg("Video processing restarted");
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to restart video processing");
    }
  }
  async function saveVideo(e) {
    e.preventDefault();
    if (
      !editVideo.courseId ||
      (courseHasParts(editVideo.courseId) && !editVideo.coursePartId)
    ) {
      setMsg("Select a course and course part before saving");
      return;
    }
    try {
      await api.patch(`/api/admin/videos/${editVideo._id}`, {
        title: editVideo.title,
        courseId: editVideo.courseId,
        coursePartId: editVideo.coursePartId,
      });
      setEditVideo(null);
      await loadDashboardData();
      setMsg("Video details updated");
    } catch (e) {
      setMsg(e.response?.data?.message || "Unable to update video");
    }
  }
  const filteredStudents = students.filter(
    (student) =>
      !studentCourse || String(student.selectedCourse?._id) === studentCourse,
  );
  const pendingCount = students.filter(
    (student) => student.status === "pending",
  ).length;
  const navigation = [
    ["overview", "Dashboard"],
    ["students", "Students"],
    ["courses", "Courses"],
    ["notes", "Notes"],
    ["videos", "Videos"],
    ["announcements", "Announcements"],
  ];
  const navigationIcons = {
    overview: "M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z",
    students:
      "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm12 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
    courses:
      "M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z",
    notes:
      "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8m-8 4h8",
    videos:
      "M3 5h18v14H3zM10 9l5 3-5 3z",
    announcements:
      "M3 11v2a2 2 0 0 0 2 2h2l5 4V5l-5 4H5a2 2 0 0 0-2 2Zm9-2 8-4v12l-8-4m-5 6 1 3h3l-1-3",
  };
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
                    ...(student.selectedCourseParts || []).map((id) =>
                      String(id),
                    ),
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
                          <summary
                            aria-label={`Select course parts for ${student.name}`}
                          >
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
                                        : uniqueIds.filter(
                                            (id) => id !== partId,
                                          );
                                      const activePart =
                                        String(student.selectedCoursePart) ===
                                          partId && !e.target.checked
                                          ? nextIds[0] || ""
                                          : student.selectedCoursePart ||
                                            nextIds[0] ||
                                            "";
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
                        <span className="table-secondary">
                          No parts available
                        </span>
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
  const pendingStudentCards = (studentsToShow) => (
    <div className="pending-student-grid">
      {studentsToShow.map((student) => {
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
          <article className="pending-student-card" key={student._id}>
            <div className="pending-student-header">
              <div>
                <strong>{student.name}</strong>
                <span className="table-secondary">{student.email}</span>
              </div>
              <span className="status-badge status-pending">Pending</span>
            </div>
            <div className="pending-student-fields">
              <label>
                <span>Course</span>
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
              </label>
              <div className="pending-student-parts">
                <span>Course parts</span>
                {parts.length > 0 ? (
                  <details className="student-parts-dropdown">
                    <summary>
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
                                    : student.selectedCoursePart ||
                                      nextIds[0] ||
                                      "";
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
                  <span className="pending-no-parts">No parts available</span>
                )}
              </div>
            </div>
            <div className="table-actions pending-student-actions">
              <button
                type="button"
                onClick={() =>
                  status(
                    student._id,
                    "approved",
                    student.selectedCourse?._id,
                    student.selectedCoursePart,
                    uniqueIds,
                  )
                }
              >
                Approve
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => status(student._id, "blocked")}
              >
                Block
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => deleteStudent(student)}
              >
                Delete
              </button>
            </div>
          </article>
        );
      })}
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
                  {course.description && (
                    <span className="table-secondary">{course.description}</span>
                  )}
                  <span className="table-secondary">{count} students</span>
                </div>
              </div>
              <div className="table-actions">
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() =>
                    setEditCourse({
                      _id: course._id,
                      courseName: course.courseName,
                      description: course.description || "",
                      notesDurationDays:
                        course.notesDurationDays ?? (course.hideContentAfterDuration ? course.durationDays : "") ?? "",
                      hideNotesAfterDuration:
                        course.hideNotesAfterDuration ?? course.hideContentAfterDuration ?? false,
                      videosDurationDays:
                        course.videosDurationDays ?? (course.hideContentAfterDuration ? course.durationDays : "") ?? "",
                      hideVideosAfterDuration:
                        course.hideVideosAfterDuration ?? course.hideContentAfterDuration ?? false,
                    })
                  }
                >
                  Edit details
                </button>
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
            {editCourse?._id === course._id && (
              <form className="admin-form course-edit-form" onSubmit={saveCourse}>
                <input
                  aria-label="Course name"
                  value={editCourse.courseName}
                  onChange={(e) =>
                    setEditCourse({ ...editCourse, courseName: e.target.value })
                  }
                  required
                />
                <textarea
                  aria-label="Course description"
                  placeholder="Course description"
                  value={editCourse.description}
                  onChange={(e) =>
                    setEditCourse({ ...editCourse, description: e.target.value })
                  }
                  rows={2}
                />
                <fieldset className="course-expiry-group">
                  <legend>Notes access</legend>
                  <input
                    type="number"
                    aria-label="Notes access duration in days"
                    placeholder="Notes duration in days"
                    min="1"
                    step="1"
                    required={editCourse.hideNotesAfterDuration}
                    value={editCourse.notesDurationDays}
                    onChange={(e) =>
                      setEditCourse({
                        ...editCourse,
                        notesDurationDays: e.target.value,
                      })
                    }
                  />
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={editCourse.hideNotesAfterDuration}
                      onChange={(e) =>
                        setEditCourse({
                          ...editCourse,
                          hideNotesAfterDuration: e.target.checked,
                        })
                      }
                    />
                    Hide notes after this duration
                  </label>
                </fieldset>
                <fieldset className="course-expiry-group">
                  <legend>Video access</legend>
                  <input
                    type="number"
                    aria-label="Video access duration in days"
                    placeholder="Video duration in days"
                    min="1"
                    step="1"
                    required={editCourse.hideVideosAfterDuration}
                    value={editCourse.videosDurationDays}
                    onChange={(e) =>
                      setEditCourse({
                        ...editCourse,
                        videosDurationDays: e.target.value,
                      })
                    }
                  />
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={editCourse.hideVideosAfterDuration}
                      onChange={(e) =>
                        setEditCourse({
                          ...editCourse,
                          hideVideosAfterDuration: e.target.checked,
                        })
                      }
                    />
                    Hide videos after this duration
                  </label>
                </fieldset>
                <p className="table-secondary course-duration-help">
                  Both countdowns start when a student is approved or assigned
                  to this course.
                </p>
                <div className="table-actions">
                  <button type="submit">Save details</button>
                  <button
                    type="button"
                    className="button-secondary"
                    onClick={() => setEditCourse(null)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
            {expanded && (
              <div className="course-parts-panel">
                {(course.parts || []).length ? (
                  course.parts.map((part) => (
                    <div className="course-part-row" key={part._id}>
                      {editCoursePart?.courseId === course._id &&
                      editCoursePart.partId === part._id ? (
                        <form
                          className="course-part-edit-form"
                          onSubmit={saveCoursePart}
                        >
                          <input
                            aria-label={`Part name for ${course.courseName}`}
                            value={editCoursePart.name}
                            onChange={(e) =>
                              setEditCoursePart({
                                ...editCoursePart,
                                name: e.target.value,
                              })
                            }
                            maxLength={100}
                            required
                          />
                          <button type="submit">Save</button>
                          <button
                            type="button"
                            className="button-secondary"
                            onClick={() => setEditCoursePart(null)}
                          >
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <>
                          <span>{part.name}</span>
                          <div className="table-actions">
                            <button
                              type="button"
                              className="button-secondary"
                              onClick={() =>
                                setEditCoursePart({
                                  courseId: course._id,
                                  partId: part._id,
                                  name: part.name,
                                })
                              }
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="danger"
                              onClick={() => removeCoursePart(course, part)}
                            >
                              Delete
                            </button>
                          </div>
                        </>
                      )}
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
              {courseHasParts(editNote.courseId)
                ? "Select course part"
                : "All course parts"}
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
        <button>
          {editAnnouncement ? "Save changes" : "Publish announcement"}
        </button>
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
                <span className="status-badge status-highlighted">
                  Highlighted
                </span>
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
        <nav className="student-section-nav" aria-label="Student learning sections">
          <button
            type="button"
            className={studentSection === "notes" ? "active" : ""}
            aria-current={studentSection === "notes" ? "page" : undefined}
            onClick={() => setStudentSection("notes")}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8m-8 4h8" />
            </svg>
            Notes
          </button>
          <button
            type="button"
            className={studentSection === "videos" ? "active" : ""}
            aria-current={studentSection === "videos" ? "page" : undefined}
            onClick={() => setStudentSection("videos")}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="m10 9 5 3-5 3z" />
            </svg>
            Video Lectures
          </button>
        </nav>
        {studentSection === "notes" && (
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
                                (part) =>
                                  String(part._id) === String(note.coursePartId),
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
        )}
        {studentSection === "videos" && (
          <section className="card">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Fast adaptive streaming</p>
                <h2>Video Lectures</h2>
              </div>
            </div>
            {videos.length === 0 ? (
              <p className="empty-row">No videos have been published yet.</p>
            ) : (
              <div className="admin-list">
                {videos.map((video) => (
                  <div className="admin-list-item" key={video._id}>
                    <div>
                      <strong>{video.title}</strong>
                      <span className="table-secondary">
                        {video.courseId?.courseName || "Course"}
                        {video.status === "processing" ? " · Processing" : video.status === "failed" ? " · Failed" : " · Ready"}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={video.status !== "ready"}
                      onClick={() => setActiveVideo(video)}
                    >
                      Watch video
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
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
          <Suspense fallback={<p role="status">Loading video player…</p>}>
            <VideoViewer video={activeVideo} onClose={() => setActiveVideo(null)} />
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
              <span className="sidebar-indicator" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d={navigationIcons[id]} />
                </svg>
              </span>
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
      <div
        className={`admin-main ${section === "overview" ? "admin-main-overview" : ""}`}
      >
        <header className="admin-topbar">
          <div>
            <p className="eyebrow">Vande Digital Academy</p>
            <h1>{navigation.find(([id]) => id === section)?.[1]}</h1>
            {section === "overview" && (
              <p className="admin-topbar-subtitle">
                Welcome back, {user.name}! Here&apos;s what&apos;s happening
                today.
              </p>
            )}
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
              <span>Refresh</span>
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
                <span className="admin-stat-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm12 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </span>
                <div className="admin-stat-copy">
                  <span>Total students</span>
                  <strong>{students.length}</strong>
                </div>
              </article>
              <article className="admin-stat-card">
                <span className="admin-stat-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                </span>
                <div className="admin-stat-copy">
                  <span>Pending approvals</span>
                  <strong>{pendingCount}</strong>
                </div>
              </article>
              <article className="admin-stat-card">
                <span className="admin-stat-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 1 4 17.5zM4 17.5A2.5 2.5 0 0 1 6.5 15H20" />
                  </svg>
                </span>
                <div className="admin-stat-copy">
                  <span>Total courses</span>
                  <strong>{courses.length}</strong>
                </div>
              </article>
              <article className="admin-stat-card">
                <span className="admin-stat-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8m-8 4h8" />
                  </svg>
                </span>
                <div className="admin-stat-copy">
                  <span>Published PDF notes</span>
                  <strong>{notes.length}</strong>
                </div>
              </article>
              <article className="admin-stat-card">
                <span className="admin-stat-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <rect x="3" y="5" width="18" height="14" rx="2" />
                    <path d="m10 9 5 3-5 3z" />
                  </svg>
                </span>
                <div className="admin-stat-copy">
                  <span>Published videos</span>
                  <strong>{videos.length}</strong>
                </div>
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
              {students.filter((student) => student.status === "pending")
                .length ? (
                pendingStudentCards(
                  students.filter((student) => student.status === "pending"),
                )
              ) : (
                <p className="empty-row">No pending approvals.</p>
              )}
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
                  <span className="small">
                    or click to browse · PDF up to 25 MB
                  </span>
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
                  PDFs upload without compression. Scanned documents are
                  clearest at 150–300 DPI.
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
                  <p className="eyebrow">Learning materials</p>
                  <h2>Upload video</h2>
                </div>
              </div>
              <form className="admin-form" onSubmit={uploadVideo}>
                <div className="note-upload-fields">
                  <input
                    placeholder="Video title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                    disabled={isUploadingVideo}
                  />
                  <select
                    value={courseId}
                    onChange={(e) => { setCourseId(e.target.value); setCoursePartId(""); }}
                    required
                    disabled={isUploadingVideo}
                  >
                    <option value="">Choose course</option>
                    {courses.map((course) => (
                      <option value={course._id} key={course._id}>{course.courseName}</option>
                    ))}
                  </select>
                  <select
                    value={coursePartId}
                    onChange={(e) => setCoursePartId(e.target.value)}
                    required={courseHasParts(courseId)}
                    disabled={!courseId || isUploadingVideo}
                  >
                    <option value="">
                      {courseHasParts(courseId) ? "Choose course part" : "All parts"}
                    </option>
                    {courseParts(courseId).map((part) => (
                      <option key={part._id} value={part._id}>{part.name}</option>
                    ))}
                  </select>
                </div>
                <label className={`pdf-dropzone ${videoFile ? "has-file" : ""}`}>
                  <input
                    type="file"
                    accept="video/mp4,video/x-matroska,video/quicktime,video/x-msvideo,video/webm"
                    onChange={(e) => chooseVideo(e.target.files?.[0])}
                    required
                    disabled={isUploadingVideo}
                  />
                  <strong>{videoFile ? "Choose a different video" : "Choose a video"}</strong>
                  <span className="small">MP4, MKV, MOV, AVI or WebM · up to 5 GB</span>
                </label>
                {videoFile && (
                  <div className="pdf-selected-file">
                    <div>
                      <strong>{videoFile.name}</strong>
                      <span className="small">{(videoFile.size / (1024 * 1024)).toFixed(2)} MB</span>
                    </div>
                  </div>
                )}
                {isUploadingVideo && (
                  <div className="upload-progress" role="status">
                    <div className="upload-progress-copy">
                      <span>{uploadProgress < 100 ? "Uploading video" : "Finalizing upload"}</span>
                      <span>{uploadProgress}%</span>
                    </div>
                    <progress max="100" value={uploadProgress}>{uploadProgress}%</progress>
                  </div>
                )}
                <p className="small">Uploaded files stay on this PC/disk. FFmpeg creates 360p, 720p and 1080p HLS streams.</p>
                <button
                  type="submit"
                  disabled={!videoFile || !title.trim() || !courseId || (courseHasParts(courseId) && !coursePartId) || isUploadingVideo}
                >
                  {isUploadingVideo ? "Uploading…" : "Upload video"}
                </button>
              </form>
            </section>
            <section className="card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Published materials</p>
                  <h2>Video management</h2>
                </div>
              </div>
              <div className="admin-list">
                {videos.map((video) => (
                  <div className="video-management-item" key={video._id}>
                    <div className="admin-list-item">
                      <div>
                        <strong>{video.title}</strong>
                        <span className="table-secondary">
                          {video.courseId?.courseName || "Course"} · {video.status}
                        </span>
                      </div>
                      <div className="table-actions">
                        <button
                          type="button"
                          disabled={video.status !== "ready"}
                          onClick={() => setActiveVideo(video)}
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          className="button-secondary"
                          onClick={() =>
                            setEditVideo({
                              _id: video._id,
                              title: video.title,
                              courseId: video.courseId?._id || "",
                              coursePartId: video.coursePartId || "",
                            })
                          }
                        >
                          Edit
                        </button>
                        {video.status === "failed" && (
                          <button
                            type="button"
                            className="button-secondary"
                            onClick={() => retryVideo(video)}
                          >
                            Retry processing
                          </button>
                        )}
                        <button type="button" className="danger" onClick={() => removeVideo(video)}>Delete</button>
                      </div>
                    </div>
                    {video.status === "processing" && (
                      <div className="video-processing-progress" role="status" aria-label="Video processing progress">
                        <div className="upload-progress-copy">
                          <span>{video.processingStage || "Preparing video streams"}</span>
                          <span>{Number(video.processingProgress || 0)}%</span>
                        </div>
                        <progress
                          max="100"
                          value={Number(video.processingProgress || 0)}
                        >
                          {Number(video.processingProgress || 0)}%
                        </progress>
                      </div>
                    )}
                    {editVideo?._id === video._id && (
                      <form className="admin-form video-edit-form" onSubmit={saveVideo}>
                        <input
                          aria-label="Video title"
                          value={editVideo.title}
                          onChange={(e) =>
                            setEditVideo({ ...editVideo, title: e.target.value })
                          }
                          maxLength={180}
                          required
                        />
                        <select
                          aria-label="Video course"
                          value={editVideo.courseId}
                          onChange={(e) =>
                            setEditVideo({
                              ...editVideo,
                              courseId: e.target.value,
                              coursePartId: "",
                            })
                          }
                          required
                        >
                          <option value="">Choose course</option>
                          {courses.map((course) => (
                            <option key={course._id} value={course._id}>
                              {course.courseName}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="Video course part"
                          value={editVideo.coursePartId}
                          onChange={(e) =>
                            setEditVideo({
                              ...editVideo,
                              coursePartId: e.target.value,
                            })
                          }
                          required={courseHasParts(editVideo.courseId)}
                          disabled={!editVideo.courseId}
                        >
                          <option value="">
                            {courseHasParts(editVideo.courseId)
                              ? "Choose course part"
                              : "All parts"}
                          </option>
                          {courseParts(editVideo.courseId).map((part) => (
                            <option key={part._id} value={part._id}>
                              {part.name}
                            </option>
                          ))}
                        </select>
                        <div className="table-actions">
                          <button type="submit">Save changes</button>
                          <button
                            type="button"
                            className="button-secondary"
                            onClick={() => setEditVideo(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                ))}
                {videos.length === 0 && <p className="empty-row">No videos uploaded yet.</p>}
              </div>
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
          <Suspense fallback={<p role="status">Loading video player…</p>}>
            <VideoViewer
              video={activeVideo}
              onClose={() => setActiveVideo(null)}
            />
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
      setSessionNotice(
        "Your session ended or was replaced by a login on another device. Please sign in again.",
      );
    }
    window.addEventListener("academy:session-expired", handleSessionExpired);
    return () =>
      window.removeEventListener(
        "academy:session-expired",
        handleSessionExpired,
      );
  }, []);
  useEffect(() => {
    api
      .get("/api/auth/me")
      .then((r) => setUser(r.data.user))
      .catch(() => {})
      .finally(() => setChecking(false));
  }, []);
  if (apiConfigError) {
    return (
      <main className="card account-status-card">
        <Brand />
        <h2>Frontend configuration required</h2>
        <p>{apiConfigError}</p>
        <p>Set VITE_API_URL to the backend origin and rebuild the frontend.</p>
      </main>
    );
  }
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
          sessionNotice={sessionNotice}
          clearSessionNotice={() => setSessionNotice("")}
        />
      )}
    </BrowserRouter>
  );
}
export default App;
