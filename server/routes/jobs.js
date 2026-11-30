// FR3 post jobs, FR4 browse jobs and send proposals, FR5 accept a proposal (deploys escrow),
// FR17 reviews, FR20 messages.
const express = require("express");
const { wrap, cleanEth, cleanText, toWei } = require("./util");

const MAX_BUDGET_WEI = toWei("1000000");

module.exports = function jobRoutes({ repos, chain, auth, notifications }) {
  const router = express.Router();
  router.use(["/jobs", "/proposals"], auth.requireAuth); // only this router's paths, so unknown /api paths still get a 404
  const { jobs, users, conversations } = repos;

  router.get(
    "/jobs",
    wrap(async (req, res) => {
      const { id, role } = req.user;
      let rows;
      if (req.query.mine) {
        rows = jobs.mine(id, role);
        // Unread messages for every job in one grouped query (not one query per job).
        const unread = conversations.unreadByJob(rows.map((j) => j.id), id);
        for (const j of rows) {
          j.unread_messages = unread[j.id] || 0;
          // The arbiter's page shows Pause or Unpause. The pause routes store the contract's state
          // in jobs.paused, so the list no longer asks the chain once per job.
          j.paused = Boolean(j.paused);
        }
      } else {
        rows = jobs.openWithClientName();
        // Search for freelancers on "Find work": words in the title, description or skills, and a minimum budget.
        const q = String(req.query.q || "").trim().toLowerCase();
        if (q) rows = rows.filter((j) => `${j.title} ${j.description} ${j.skills}`.toLowerCase().includes(q));
        const minBudget = cleanEth(req.query.min_budget);
        if (minBudget) rows = rows.filter((j) => toWei(j.budget_eth) >= toWei(minBudget));
      }
      res.json(rows);
    })
  );

  router.post("/jobs", auth.requireRole("client"), (req, res) => {
    const { budget_eth, skills } = req.body || {};
    const title = cleanText(req.body && req.body.title, 120);
    const description = cleanText(req.body && req.body.description, 5000);
    const budget = cleanEth(budget_eth);
    if (!title || !description || !budget) {
      return res.status(400).json({
        error: "A title (max 120 characters), a description (max 5000) and a positive budget_eth are required",
      });
    }
    if (toWei(budget) > MAX_BUDGET_WEI) return res.status(400).json({ error: "Budget cannot be more than 1,000,000 ETH" });
    const job = jobs.create({ clientId: req.user.id, title, description, budget, skills: String(skills || "").trim().slice(0, 300) });
    res.status(201).json(job);
  });

  router.get("/jobs/:id", (req, res) => {
    const job = jobs.byId(req.params.id);
    if (!job) return res.status(404).json({ error: "Job not found" });
    const involved = [job.client_id, job.freelancer_id, job.arbiter_id].includes(req.user.id);
    if (!involved) return res.json({ ...job, paused: Boolean(job.paused), milestones: [] });
    // Everything the job page shows, in 4 statements however many milestones there are:
    // the milestones, then all their risk scores, history and files, grouped by milestone in JS.
    // Same row shapes as GET /milestones/:id: risk rows keep milestone_id, history and files do not.
    const byMilestone = (rows, keepId) => {
      const map = new Map();
      for (const row of rows) {
        const { milestone_id, ...rest } = row;
        if (!map.has(milestone_id)) map.set(milestone_id, []);
        map.get(milestone_id).push(keepId ? row : rest);
      }
      return map;
    };
    const risk = byMilestone(repos.milestones.assessmentsForJob(job.id), true);
    const history = byMilestone(repos.milestones.historyForJob(job.id), false);
    const files = byMilestone(repos.conversations.milestoneFilesForJob(job.id), false);
    const milestones = repos.milestones.forJob(job.id).map((m) => ({
      ...m,
      risk: risk.get(m.id) || [],
      history: history.get(m.id) || [],
      attachments: files.get(m.id) || [],
    }));
    res.json({ ...job, paused: Boolean(job.paused), milestones });
  });

  // ---- proposals ----
  router.post("/jobs/:id/proposals", auth.requireRole("freelancer"), (req, res) => {
    const job = jobs.byId(req.params.id);
    if (!job || job.status !== "open") return res.status(404).json({ error: "Open job not found" });
    const { price_eth } = req.body || {};
    const cover_letter = cleanText(req.body && req.body.cover_letter, 3000);
    const price = cleanEth(price_eth);
    if (!cover_letter || !price) {
      return res.status(400).json({ error: "A cover letter (max 3000 characters) and a positive price_eth are required" });
    }
    if (jobs.hasProposal(job.id, req.user.id)) {
      return res.status(409).json({ error: "You already sent a proposal for this job" });
    }
    const proposal = jobs.createProposal({ jobId: job.id, freelancerId: req.user.id, coverLetter: cover_letter, price });
    notifications.notify(job.client_id, `New proposal on "${job.title}"`, `#/job/${job.id}`);
    res.status(201).json(proposal);
  });

  router.get("/jobs/:id/proposals", auth.requireRole("client"), (req, res) => {
    const job = jobs.byId(req.params.id);
    if (!job || job.client_id !== req.user.id) return res.status(404).json({ error: "Job not found" });
    res.json(jobs.proposalsWithFreelancer(job.id));
  });

  router.post(
    "/proposals/:id/accept",
    auth.requireRole("client"),
    wrap(async (req, res) => {
      const proposal = jobs.proposalById(req.params.id);
      const job = proposal && jobs.byId(proposal.job_id);
      if (!job || job.client_id !== req.user.id) return res.status(404).json({ error: "Proposal not found" });
      if (job.status !== "open" || proposal.status !== "pending") {
        return res.status(409).json({ error: "This job already has a freelancer" });
      }
      const arbiter = users.arbiterWithFewestJobs();
      if (!arbiter) return res.status(503).json({ error: "No arbiter is available yet" });
      const client = users.byId(job.client_id);
      const freelancer = users.byId(proposal.freelancer_id);

      const { address, txHash } = await chain.deployEscrow(client, freelancer, arbiter);

      const others = jobs.otherPendingProposals(job.id, proposal.id);
      const updated = jobs.acceptProposal({ proposal, jobId: job.id, freelancerId: freelancer.id, arbiterId: arbiter.id, escrowAddress: address });
      notifications.notify(freelancer.id, `Your proposal for "${job.title}" was accepted`, `#/job/${job.id}`);
      for (const o of others) notifications.notify(o.freelancer_id, `Another freelancer was chosen for "${job.title}"`, `#/job/${job.id}`);
      res.json({ ...updated, deploy_tx: txHash });
    })
  );

  // ---- FR17: reviews ----
  // Once a job is completed, the client and the freelancer each rate the other once (1 to 5 stars).

  router.get("/jobs/:id/reviews", (req, res) => {
    const job = jobs.byId(req.params.id);
    if (!job || ![job.client_id, job.freelancer_id, job.arbiter_id].includes(req.user.id)) {
      return res.status(404).json({ error: "Job not found" });
    }
    res.json(conversations.reviewsForJob(job.id));
  });

  router.post("/jobs/:id/reviews", (req, res) => {
    const job = jobs.byId(req.params.id);
    const me = req.user.id;
    if (!job || (job.client_id !== me && job.freelancer_id !== me)) return res.status(404).json({ error: "Job not found" });
    if (job.status !== "completed") return res.status(409).json({ error: "You can review once the job is completed" });
    const rating = Number(req.body && req.body.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ error: "rating must be a whole number from 1 to 5" });
    const comment = String((req.body && req.body.comment) || "").trim();
    if (comment.length > 1000) return res.status(400).json({ error: "The comment is limited to 1000 characters" });
    if (conversations.hasReviewed(job.id, me)) {
      return res.status(409).json({ error: "You already reviewed this job" });
    }
    const reviewee = me === job.client_id ? job.freelancer_id : job.client_id;
    const review = conversations.addReview({ jobId: job.id, reviewerId: me, revieweeId: reviewee, rating, comment });
    notifications.notify(reviewee, `You received a ${rating}-star review for "${job.title}"`, `#/job/${job.id}`);
    res.status(201).json(review);
  });

  // ---- FR20: messages ----
  // The client and the freelancer of a job can write; the arbiter can read (useful in a dispute).

  function messageAccess(job, userId) {
    if (!job || !job.freelancer_id) return null;
    if (userId === job.client_id || userId === job.freelancer_id) return "write";
    if (userId === job.arbiter_id) return "read";
    return null;
  }

  router.get("/jobs/:id/messages", (req, res) => {
    const job = jobs.byId(req.params.id);
    if (!messageAccess(job, req.user.id)) return res.status(404).json({ error: "Job not found" });
    const rows = conversations.messagesForJob(job.id);
    // Reading the thread marks it as seen. The chat refreshes every 4 seconds, so only write the
    // marker when there is a newer message than the one already marked.
    const last = rows.length ? rows[rows.length - 1].id : 0;
    if (last > conversations.lastSeen(job.id, req.user.id)) conversations.markSeen(job.id, req.user.id, last);
    res.json(rows);
  });

  router.post("/jobs/:id/messages", (req, res) => {
    const job = jobs.byId(req.params.id);
    const access = messageAccess(job, req.user.id);
    if (!access) return res.status(404).json({ error: "Job not found" });
    if (access !== "write") return res.status(403).json({ error: "The arbiter can read this conversation but not write in it" });
    // A message is text, a file the sender uploaded to this job first (attachment_id), or both.
    const text = String((req.body && req.body.body) || "").trim();
    if (text.length > 2000) return res.status(400).json({ error: "A message is limited to 2000 characters" });
    let attachment = null;
    if (req.body && req.body.attachment_id) {
      attachment = conversations.unsentAttachment(req.body.attachment_id, job.id, req.user.id);
      if (!attachment) return res.status(404).json({ error: "File not found, or already sent" });
    }
    if (!text && !attachment) return res.status(400).json({ error: "Write a message or attach a file" });
    const message = conversations.addMessage({ jobId: job.id, senderId: req.user.id, body: text });
    if (attachment) conversations.linkAttachmentToMessage(attachment.id, message.id);
    const other = req.user.id === job.client_id ? job.freelancer_id : job.client_id;
    notifications.notify(other, `New message on "${job.title}"`, `#/job/${job.id}`);
    res.status(201).json(message);
  });

  return router;
};
