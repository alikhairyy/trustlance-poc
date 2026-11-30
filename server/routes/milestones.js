// FR6 add milestones, FR7 fund, FR8 submit (+ FR9/FR10 risk check), FR11 approve / dispute,
// FR12 appeal, FR15 milestone history.
const express = require("express");
const { wrap, cleanEth, cleanText, toWei, isWebUrl } = require("./util");
const { chainError } = require("./chainErrors");

module.exports = function milestoneRoutes({ repos, chain, risk, auth, notifications, milestoneState }) {
  const router = express.Router();
  router.use(["/jobs", "/milestones"], auth.requireAuth); // only this router's paths, so unknown /api paths still get a 404
  const { sync, finishIfDone } = milestoneState;
  const user = (id) => repos.users.byId(id);
  const logEvent = repos.milestones.logEvent;

  // Loads milestone + job and checks the caller has the right role on this job.
  function load(req, res, role) {
    const m = repos.milestones.byId(req.params.id);
    const job = m && repos.jobs.byId(m.job_id);
    if (!job) {
      res.status(404).json({ error: "Milestone not found" });
      return null;
    }
    const owner = { client: job.client_id, freelancer: job.freelancer_id, arbiter: job.arbiter_id }[role];
    if (req.user.role !== role || owner !== req.user.id) {
      res.status(403).json({ error: `Only this job's ${role} can do this` });
      return null;
    }
    if (m.status === "cancelled") {
      res.status(409).json({ error: "This milestone was cancelled" });
      return null;
    }
    return { m, job };
  }

  router.post(
    "/jobs/:id/milestones",
    auth.requireRole("client"),
    wrap(async (req, res) => {
      const job = repos.jobs.byId(req.params.id);
      if (!job || job.client_id !== req.user.id) return res.status(404).json({ error: "Job not found" });
      if (job.status !== "in_progress") return res.status(409).json({ error: "Accept a proposal before adding milestones" });
      const title = cleanText(req.body && req.body.title, 120);
      const amount = cleanEth(req.body && req.body.amount_eth);
      if (!title || !amount) {
        return res.status(400).json({ error: "A title (max 120 characters) and a positive amount_eth are required" });
      }
      // Milestones cannot add up to more than the job's budget (refunded and cancelled ones do not count).
      if (repos.milestones.plannedWei(job.id) + toWei(amount) > toWei(job.budget_eth)) {
        return res.status(400).json({ error: `Milestones would exceed the job budget of ${job.budget_eth} ETH` });
      }
      try {
        const { chainIndex, txHash } = await chain.addMilestone(job.escrow_address, user(req.user.id), amount);
        const id = repos.milestones.create({ jobId: job.id, chainIndex, title, amount });
        logEvent(id, req.user.id, "created", `${amount} ETH`, txHash);
        res.status(201).json(repos.milestones.byId(id));
      } catch (err) {
        chainError(res, err);
      }
    })
  );

  router.get("/milestones/:id", (req, res) => {
    const m = repos.milestones.byId(req.params.id);
    const job = m && repos.jobs.byId(m.job_id);
    if (!job || ![job.client_id, job.freelancer_id, job.arbiter_id].includes(req.user.id)) {
      return res.status(404).json({ error: "Milestone not found" });
    }
    res.json({
      ...m,
      job: { id: job.id, title: job.title, escrow_address: job.escrow_address },
      risk: repos.milestones.assessments(m.id),
      history: repos.milestones.history(m.id),
      attachments: repos.conversations.milestoneFiles(m.id),
    });
  });

  router.post(
    "/milestones/:id/fund",
    wrap(async (req, res) => {
      const ctx = load(req, res, "client");
      if (!ctx) return;
      try {
        const { txHash } = await chain.fund(ctx.job.escrow_address, user(req.user.id), ctx.m.chain_index, ctx.m.amount_eth);
        logEvent(ctx.m.id, req.user.id, "funded", `${ctx.m.amount_eth} ETH locked in escrow`, txHash);
        notifications.notify(ctx.job.freelancer_id, `Milestone "${ctx.m.title}" is funded. You can start.`, `#/job/${ctx.job.id}`);
        res.json(await sync(ctx.m, ctx.job));
      } catch (err) {
        chainError(res, err);
      }
    })
  );

  router.post(
    "/milestones/:id/submit",
    wrap(async (req, res) => {
      const ctx = load(req, res, "freelancer");
      if (!ctx) return;
      const { note } = req.body || {};
      // The deliverable is a link, attached files, or both.
      const deliverable_url = String((req.body && req.body.deliverable_url) || "").trim();
      const myFiles = repos.conversations.milestoneFiles(ctx.m.id).filter((a) => a.uploader_id === req.user.id).length;
      if (deliverable_url && (!isWebUrl(deliverable_url) || deliverable_url.length > 2000)) {
        return res.status(400).json({ error: "The deliverable link must start with http:// or https://" });
      }
      if (!deliverable_url && !myFiles) {
        return res.status(400).json({ error: "Add a link to your work or attach at least one file" });
      }
      if (String(note || "").length > 2000) return res.status(400).json({ error: "The note is limited to 2000 characters" });
      const before = await chain.readMilestone(ctx.job.escrow_address, ctx.m.chain_index);
      if (before.status !== "funded") {
        return res.status(409).json({ error: "The milestone is not in the right state for this action", contract_error: "WrongStatus" });
      }

      // FR9: score the payout wallet BEFORE the work is marked submitted on-chain. If the work
      // were submitted first, the client could approve it while the score is still being computed,
      // before a high-risk flag lands. Now submit and flag are sent back to back.
      let assessment;
      try {
        assessment = await risk.assessPayout({ caseId: `milestone-${ctx.m.id}`, freelancer: user(req.user.id) });
      } catch (err) {
        // Fail safe: if the engine is down, hold for a human instead of releasing unchecked.
        assessment = {
          score: 1,
          band: "high",
          action: "hold_for_review",
          reason: "Risk check unavailable, so the payment is held for arbiter review.",
          modelVersion: "unavailable",
          auditHash: null,
        };
      }

      let txHash;
      try {
        ({ txHash } = await chain.submit(ctx.job.escrow_address, user(req.user.id), ctx.m.chain_index));
      } catch (err) {
        return chainError(res, err);
      }
      repos.milestones.setDeliverable(ctx.m.id, deliverable_url, note || "");
      logEvent(
        ctx.m.id, req.user.id, "submitted",
        [deliverable_url, myFiles ? `${myFiles} attached ${myFiles === 1 ? "file" : "files"}` : ""].filter(Boolean).join(" · "),
        txHash
      );

      // FR10: hold the payment on-chain if the risk is high.
      repos.milestones.saveAssessment(ctx.m.id, assessment);
      logEvent(ctx.m.id, null, "risk_scored", `${assessment.score} (${assessment.band}): ${assessment.action}`);

      if (assessment.action === "hold_for_review") {
        const flagged = await chain.flag(ctx.job.escrow_address, ctx.m.chain_index, assessment.reason);
        logEvent(ctx.m.id, null, "risk_flagged", assessment.reason, flagged.txHash);
        notifications.notify(ctx.job.arbiter_id, `Milestone "${ctx.m.title}" was flagged for review`, `#/job/${ctx.job.id}`);
        notifications.notify(ctx.job.freelancer_id, `Milestone "${ctx.m.title}" is held for review. You can appeal.`, `#/job/${ctx.job.id}`);
      }
      notifications.notify(ctx.job.client_id, `Work submitted for "${ctx.m.title}"`, `#/job/${ctx.job.id}`);
      res.json({ milestone: await sync(ctx.m, ctx.job), risk: assessment });
    })
  );

  // The client closes the job when the work is finished, even if not all of the budget was used.
  router.post("/jobs/:id/complete", auth.requireRole("client"), (req, res) => {
    const job = repos.jobs.byId(req.params.id);
    if (!job || job.client_id !== req.user.id) return res.status(404).json({ error: "Job not found" });
    if (job.status !== "in_progress") return res.status(409).json({ error: "Only a job in progress can be closed" });
    if (repos.milestones.openCount(job.id) > 0) {
      return res.status(409).json({ error: "Settle or cancel every open milestone before closing the job" });
    }
    repos.jobs.markCompleted(job.id);
    notifications.notify(job.freelancer_id, `The client closed the job "${job.title}"`, `#/job/${job.id}`);
    res.json(repos.jobs.byId(job.id));
  });

  // The client can cancel a milestone that was never funded, so it does not block the job from finishing.
  // Nothing was paid into the contract for it, so this only changes the platform's records.
  router.post(
    "/milestones/:id/cancel",
    wrap(async (req, res) => {
      const ctx = load(req, res, "client");
      if (!ctx) return;
      const s = await chain.readMilestone(ctx.job.escrow_address, ctx.m.chain_index);
      if (s.status !== "pending") return res.status(409).json({ error: "Only a milestone that was never funded can be cancelled" });
      repos.milestones.markCancelled(ctx.m.id);
      logEvent(ctx.m.id, req.user.id, "cancelled", "Cancelled before funding");
      await finishIfDone(ctx.job);
      res.json(repos.milestones.byId(ctx.m.id));
    })
  );

  router.post(
    "/milestones/:id/approve",
    wrap(async (req, res) => {
      const ctx = load(req, res, "client");
      if (!ctx) return;
      try {
        const { txHash } = await chain.approve(ctx.job.escrow_address, user(req.user.id), ctx.m.chain_index);
        logEvent(ctx.m.id, req.user.id, "approved_released", `${ctx.m.amount_eth} ETH paid to freelancer`, txHash);
        notifications.notify(ctx.job.freelancer_id, `Payment released for "${ctx.m.title}"`, `#/job/${ctx.job.id}`);
        const m = await sync(ctx.m, ctx.job);
        await finishIfDone(ctx.job);
        res.json(m);
      } catch (err) {
        chainError(res, err);
      }
    })
  );

  router.post(
    "/milestones/:id/dispute",
    wrap(async (req, res) => {
      const ctx = load(req, res, "client");
      if (!ctx) return;
      try {
        const { txHash } = await chain.dispute(ctx.job.escrow_address, user(req.user.id), ctx.m.chain_index);
        logEvent(ctx.m.id, req.user.id, "disputed", (req.body && req.body.reason) || "", txHash);
        notifications.notify(ctx.job.arbiter_id, `Milestone "${ctx.m.title}" was disputed`, `#/job/${ctx.job.id}`);
        res.json(await sync(ctx.m, ctx.job));
      } catch (err) {
        chainError(res, err);
      }
    })
  );

  // The client sends submitted work back with a note; the freelancer fixes it and submits again
  // (which runs the risk check again). The money stays locked in escrow the whole time.
  router.post(
    "/milestones/:id/request-changes",
    wrap(async (req, res) => {
      const ctx = load(req, res, "client");
      if (!ctx) return;
      const note = cleanText(req.body && req.body.note, 1000);
      if (!note) return res.status(400).json({ error: "Say what should change (max 1000 characters)" });
      try {
        const { txHash } = await chain.requestChanges(ctx.job.escrow_address, user(req.user.id), ctx.m.chain_index);
        logEvent(ctx.m.id, req.user.id, "changes_requested", note, txHash);
        notifications.notify(ctx.job.freelancer_id, `The client asked for changes on "${ctx.m.title}": ${note}`, `#/job/${ctx.job.id}`);
        res.json(await sync(ctx.m, ctx.job));
      } catch (err) {
        chainError(res, err);
      }
    })
  );

  router.post(
    "/milestones/:id/appeal",
    wrap(async (req, res) => {
      const ctx = load(req, res, "freelancer");
      if (!ctx) return;
      const note = (req.body && req.body.note) || "";
      if (!note) return res.status(400).json({ error: "An appeal note is required" });
      try {
        const { txHash } = await chain.appeal(ctx.job.escrow_address, user(req.user.id), ctx.m.chain_index, note);
        logEvent(ctx.m.id, req.user.id, "appealed", note, txHash);
        notifications.notify(ctx.job.arbiter_id, `The freelancer appealed the flag on "${ctx.m.title}"`, `#/job/${ctx.job.id}`);
        res.json(await sync(ctx.m, ctx.job));
      } catch (err) {
        chainError(res, err);
      }
    })
  );

  return router;
};
