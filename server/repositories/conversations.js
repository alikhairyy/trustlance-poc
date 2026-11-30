// Data access for what people say and share on a job: reviews, chat messages, read markers,
// attached files and notifications.
module.exports = function conversationsRepository(db) {
  const messageById = (id) => db.prepare("SELECT * FROM messages WHERE id = ?").get(id);
  const attachmentById = (id) => db.prepare("SELECT * FROM attachments WHERE id = ?").get(id);
  const unreadNotifications = (userId) =>
    db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0").get(userId).n;

  return {
    // ---- reviews ----
    reviewsForJob: (jobId) =>
      db
        .prepare(
          `SELECT r.*, u.full_name AS reviewer_name FROM reviews r JOIN users u ON u.id = r.reviewer_id
           WHERE r.job_id = ? ORDER BY r.id`
        )
        .all(jobId),
    hasReviewed: (jobId, reviewerId) => Boolean(db.prepare("SELECT 1 FROM reviews WHERE job_id = ? AND reviewer_id = ?").get(jobId, reviewerId)),
    addReview({ jobId, reviewerId, revieweeId, rating, comment }) {
      const info = db
        .prepare("INSERT INTO reviews (job_id, reviewer_id, reviewee_id, rating, comment) VALUES (?, ?, ?, ?, ?)")
        .run(jobId, reviewerId, revieweeId, rating, comment);
      return db.prepare("SELECT * FROM reviews WHERE id = ?").get(info.lastInsertRowid);
    },

    // ---- messages ----
    messagesForJob: (jobId) =>
      db
        .prepare(
          `SELECT m.id, m.sender_id, m.body, m.created_at, u.full_name AS sender_name, u.role AS sender_role,
                  a.id AS attachment_id, a.filename AS attachment_name, a.size AS attachment_size
           FROM messages m JOIN users u ON u.id = m.sender_id LEFT JOIN attachments a ON a.message_id = m.id
           WHERE m.job_id = ? ORDER BY m.id`
        )
        .all(jobId),
    addMessage({ jobId, senderId, body }) {
      const info = db.prepare("INSERT INTO messages (job_id, sender_id, body) VALUES (?, ?, ?)").run(jobId, senderId, body);
      return messageById(info.lastInsertRowid);
    },
    markSeen: (jobId, userId, lastId) =>
      db
        .prepare(
          `INSERT INTO message_reads (job_id, user_id, last_seen_id) VALUES (?, ?, ?)
           ON CONFLICT (job_id, user_id) DO UPDATE SET last_seen_id = excluded.last_seen_id`
        )
        .run(jobId, userId, lastId),
    // Unread messages per job for one user, in one statement: { jobId: count } (jobs with none are left out).
    unreadByJob(jobIds, userId) {
      if (!jobIds.length) return {};
      const rows = db
        .prepare(
          `SELECT m.job_id, COUNT(*) AS n FROM messages m
           LEFT JOIN message_reads r ON r.job_id = m.job_id AND r.user_id = ?
           WHERE m.job_id IN (${jobIds.map(() => "?").join(",")}) AND m.sender_id != ? AND m.id > COALESCE(r.last_seen_id, 0)
           GROUP BY m.job_id`
        )
        .all(userId, ...jobIds, userId);
      return Object.fromEntries(rows.map((r) => [r.job_id, r.n]));
    },
    lastSeen: (jobId, userId) => {
      const r = db.prepare("SELECT last_seen_id FROM message_reads WHERE job_id = ? AND user_id = ?").get(jobId, userId);
      return r ? r.last_seen_id : 0;
    },
    unreadCount(jobId, userId) {
      const seen = db.prepare("SELECT last_seen_id FROM message_reads WHERE job_id = ? AND user_id = ?").get(jobId, userId);
      return db
        .prepare("SELECT COUNT(*) AS n FROM messages WHERE job_id = ? AND sender_id != ? AND id > ?")
        .get(jobId, userId, seen ? seen.last_seen_id : 0).n;
    },

    // ---- attachments ----
    attachmentById,
    addAttachment({ jobId, milestoneId, uploaderId, filename, mime, size, storedName }) {
      const info = db
        .prepare(
          `INSERT INTO attachments (job_id, milestone_id, uploader_id, filename, mime, size, stored_name)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(jobId, milestoneId, uploaderId, filename, mime, size, storedName);
      return attachmentById(info.lastInsertRowid);
    },
    // A file the sender uploaded to this job and has not yet sent or attached to a milestone.
    unsentAttachment: (id, jobId, uploaderId) =>
      db
        .prepare("SELECT * FROM attachments WHERE id = ? AND job_id = ? AND uploader_id = ? AND milestone_id IS NULL AND message_id IS NULL")
        .get(id, jobId, uploaderId),
    linkAttachmentToMessage: (attachmentId, messageId) =>
      db.prepare("UPDATE attachments SET message_id = ? WHERE id = ?").run(messageId, attachmentId),
    // Files on every milestone of a job, in one statement (for the job page).
    milestoneFilesForJob: (jobId) =>
      db
        .prepare(
          `SELECT a.id, a.milestone_id, a.filename, a.mime, a.size, a.created_at, a.uploader_id, u.full_name AS uploader_name
           FROM attachments a JOIN users u ON u.id = a.uploader_id WHERE a.job_id = ? AND a.milestone_id IS NOT NULL ORDER BY a.id`
        )
        .all(jobId),
    milestoneFiles: (milestoneId) =>
      db
        .prepare(
          `SELECT a.id, a.filename, a.mime, a.size, a.created_at, a.uploader_id, u.full_name AS uploader_name
           FROM attachments a JOIN users u ON u.id = a.uploader_id WHERE a.milestone_id = ? ORDER BY a.id`
        )
        .all(milestoneId),

    // ---- notifications ----
    addNotification: (userId, message, link) =>
      db.prepare("INSERT INTO notifications (user_id, message, link) VALUES (?, ?, ?)").run(userId, message, link),
    notificationsFor: (userId, limit) =>
      db.prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT ?").all(userId, limit),
    unreadNotifications,
    markNotificationsRead(userId, ids) {
      if (ids && ids.length) {
        const mark = db.prepare("UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?");
        for (const id of ids) mark.run(id, userId);
      } else {
        db.prepare("UPDATE notifications SET is_read = 1 WHERE user_id = ?").run(userId);
      }
      return unreadNotifications(userId);
    },
  };
};
