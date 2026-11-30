// Data access for milestones, their history (events) and their AI risk assessments.
const { toWei } = require("../routes/util");

module.exports = function milestonesRepository(db) {
  const byId = (id) => db.prepare("SELECT * FROM milestones WHERE id = ?").get(id);

  return {
    byId,
    byIdInJob: (id, jobId) => db.prepare("SELECT * FROM milestones WHERE id = ? AND job_id = ?").get(id, jobId),
    forJob: (jobId) => db.prepare("SELECT * FROM milestones WHERE job_id = ? ORDER BY chain_index").all(jobId),

    create({ jobId, chainIndex, title, amount }) {
      const info = db
        .prepare("INSERT INTO milestones (job_id, chain_index, title, amount_eth) VALUES (?, ?, ?, ?)")
        .run(jobId, chainIndex, title, amount);
      return info.lastInsertRowid;
    },

    // Copies the contract's view of a milestone into the database.
    mirrorChainState(id, s) {
      db.prepare("UPDATE milestones SET status = ?, risk_flagged = ?, appealed = ?, review_deadline = ? WHERE id = ?").run(
        s.status,
        s.riskFlagged ? 1 : 0,
        s.appealed ? 1 : 0,
        s.reviewDeadline,
        id
      );
      return byId(id);
    },

    setDeliverable: (id, url, note) =>
      db.prepare("UPDATE milestones SET deliverable_url = ?, submission_note = ? WHERE id = ?").run(url, note, id),
    markCancelled: (id) => db.prepare("UPDATE milestones SET status = 'cancelled' WHERE id = ?").run(id),

    // Total planned for a job, in wei (refunded and cancelled milestones give their amount back).
    plannedWei: (jobId) =>
      db
        .prepare("SELECT amount_eth FROM milestones WHERE job_id = ? AND status NOT IN ('refunded', 'cancelled')")
        .all(jobId)
        .reduce((sum, row) => sum + toWei(row.amount_eth), 0n),

    // Total released to the freelancer for a job, in wei.
    paidWei: (jobId) =>
      db
        .prepare("SELECT amount_eth FROM milestones WHERE job_id = ? AND status = 'released'")
        .all(jobId)
        .reduce((sum, row) => sum + toWei(row.amount_eth), 0n),

    // Open = not yet settled. Cancelled milestones are ignored.
    openCount: (jobId) =>
      db.prepare("SELECT COUNT(*) AS n FROM milestones WHERE job_id = ? AND status NOT IN ('released', 'refunded', 'cancelled')").get(jobId).n,

    // ---- history ----
    logEvent: (milestoneId, actorId, event, detail = "", txHash = null) =>
      db
        .prepare("INSERT INTO milestone_events (milestone_id, actor_id, event, detail, tx_hash) VALUES (?, ?, ?, ?, ?)")
        .run(milestoneId, actorId, event, detail, txHash),

    history: (milestoneId) =>
      db
        .prepare(
          `SELECT e.event, e.detail, e.tx_hash, e.created_at, COALESCE(u.full_name, 'Risk engine') AS actor
           FROM milestone_events e LEFT JOIN users u ON u.id = e.actor_id WHERE e.milestone_id = ? ORDER BY e.id`
        )
        .all(milestoneId),

    // History of every milestone in a job, in one statement (for the job page).
    historyForJob: (jobId) =>
      db
        .prepare(
          `SELECT e.milestone_id, e.event, e.detail, e.tx_hash, e.created_at, COALESCE(u.full_name, 'Risk engine') AS actor
           FROM milestone_events e JOIN milestones m ON m.id = e.milestone_id LEFT JOIN users u ON u.id = e.actor_id
           WHERE m.job_id = ? ORDER BY e.id`
        )
        .all(jobId),

    // ---- AI risk assessments ----
    // Every assessment for a job's milestones, in one statement (for the job page).
    assessmentsForJob: (jobId) =>
      db
        .prepare("SELECT r.* FROM risk_assessments r JOIN milestones m ON m.id = r.milestone_id WHERE m.job_id = ? ORDER BY r.id")
        .all(jobId),
    saveAssessment: (milestoneId, a) =>
      db
        .prepare(
          `INSERT INTO risk_assessments (milestone_id, score, band, action, reason, model_version, audit_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(milestoneId, a.score, a.band, a.action, a.reason, a.modelVersion, a.auditHash),

    assessments: (milestoneId) => db.prepare("SELECT * FROM risk_assessments WHERE milestone_id = ? ORDER BY id").all(milestoneId),

    // The arbiter's queue: flagged or disputed milestones on their jobs, with the latest reason and appeal.
    reviewQueue: (arbiterId) =>
      db
        .prepare(
          `SELECT m.*, j.title AS job_title, j.escrow_address,
                  c.full_name AS client_name, f.full_name AS freelancer_name,
                  (SELECT reason FROM risk_assessments r WHERE r.milestone_id = m.id ORDER BY r.id DESC LIMIT 1) AS risk_reason,
                  (SELECT score  FROM risk_assessments r WHERE r.milestone_id = m.id ORDER BY r.id DESC LIMIT 1) AS risk_score,
                  (SELECT detail FROM milestone_events e WHERE e.milestone_id = m.id AND e.event = 'appealed' ORDER BY e.id DESC LIMIT 1) AS appeal_note
           FROM milestones m JOIN jobs j ON j.id = m.job_id
           JOIN users c ON c.id = j.client_id JOIN users f ON f.id = j.freelancer_id
           WHERE j.arbiter_id = ? AND (m.status = 'disputed' OR (m.status = 'submitted' AND m.risk_flagged = 1))
           ORDER BY m.review_deadline IS NULL, m.review_deadline`
        )
        .all(arbiterId),
  };
};
