// Data access for jobs and proposals.
module.exports = function jobsRepository(db) {
  const byId = (id) => db.prepare("SELECT * FROM jobs WHERE id = ?").get(id);
  const proposalById = (id) => db.prepare("SELECT * FROM proposals WHERE id = ?").get(id);

  return {
    byId,

    // "My jobs" for a user, by the column that matches their role.
    mine(userId, role) {
      const col = role === "client" ? "client_id" : role === "freelancer" ? "freelancer_id" : "arbiter_id";
      return db.prepare(`SELECT * FROM jobs WHERE ${col} = ? ORDER BY id DESC`).all(userId);
    },

    openWithClientName: () =>
      db
        .prepare(
          `SELECT j.*, u.full_name AS client_name FROM jobs j JOIN users u ON u.id = j.client_id
           WHERE j.status = 'open' ORDER BY j.id DESC`
        )
        .all(),

    create({ clientId, title, description, budget, skills }) {
      const info = db
        .prepare("INSERT INTO jobs (client_id, title, description, budget_eth, skills) VALUES (?, ?, ?, ?, ?)")
        .run(clientId, title, description, budget, skills);
      return byId(info.lastInsertRowid);
    },

    // A job created by buying a package: already assigned and in progress.
    createFromPackage({ clientId, pkg, freelancer, arbiterId, escrowAddress }) {
      const info = db
        .prepare(
          `INSERT INTO jobs (client_id, title, description, budget_eth, skills, status, freelancer_id, arbiter_id, escrow_address, package_id)
           VALUES (?, ?, ?, ?, ?, 'in_progress', ?, ?, ?, ?)`
        )
        .run(clientId, pkg.title, pkg.description || pkg.title, pkg.price_eth, freelancer.skills || "", freelancer.id, arbiterId, escrowAddress, pkg.id);
      return info.lastInsertRowid;
    },

    // Stores the contract's paused flag after the arbiter pauses or unpauses (display only).
    setPaused: (id, paused) => db.prepare("UPDATE jobs SET paused = ? WHERE id = ?").run(paused ? 1 : 0, id),

    markCompleted: (id) => db.prepare("UPDATE jobs SET status = 'completed' WHERE id = ?").run(id),

    countCompletedFor: (freelancerId) =>
      db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE freelancer_id = ? AND status = 'completed'").get(freelancerId).n,

    // ---- proposals ----
    proposalById,
    hasProposal: (jobId, freelancerId) =>
      Boolean(db.prepare("SELECT 1 FROM proposals WHERE job_id = ? AND freelancer_id = ?").get(jobId, freelancerId)),

    createProposal({ jobId, freelancerId, coverLetter, price }) {
      const info = db
        .prepare("INSERT INTO proposals (job_id, freelancer_id, cover_letter, price_eth) VALUES (?, ?, ?, ?)")
        .run(jobId, freelancerId, coverLetter, price);
      return proposalById(info.lastInsertRowid);
    },

    proposalsWithFreelancer: (jobId) =>
      db
        .prepare(
          `SELECT p.*, u.full_name AS freelancer_name, u.skills AS freelancer_skills
           FROM proposals p JOIN users u ON u.id = p.freelancer_id WHERE p.job_id = ? ORDER BY p.id`
        )
        .all(jobId),

    otherPendingProposals: (jobId, proposalId) =>
      db.prepare("SELECT freelancer_id FROM proposals WHERE job_id = ? AND id != ? AND status = 'pending'").all(jobId, proposalId),

    // Accepting is one transaction: the proposal wins, the others lose, the job is assigned.
    acceptProposal({ proposal, jobId, freelancerId, arbiterId, escrowAddress }) {
      db.transaction(() => {
        db.prepare("UPDATE proposals SET status = 'accepted' WHERE id = ?").run(proposal.id);
        db.prepare("UPDATE proposals SET status = 'rejected' WHERE job_id = ? AND id != ?").run(jobId, proposal.id);
        db.prepare(
          "UPDATE jobs SET status = 'in_progress', freelancer_id = ?, arbiter_id = ?, escrow_address = ? WHERE id = ?"
        ).run(freelancerId, arbiterId, escrowAddress, jobId);
      })();
      return byId(jobId);
    },
  };
};
