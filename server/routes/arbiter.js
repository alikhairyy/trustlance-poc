// FR13 arbiter queue and decisions, FR14 emergency pause.
const express = require("express");
const { wrap } = require("./util");
const { chainError } = require("./chainErrors");

module.exports = function arbiterRoutes({ repos, chain, auth, notifications, milestoneState }) {
  const { sync, finishIfDone } = milestoneState;
  const router = express.Router();
  // Only /api/arbiter/... routes need the arbiter role. (Applied to every path, this check
  // also answered unknown routes with "Only arbiter can do this" instead of "not found".)
  router.use("/arbiter", auth.requireAuth, auth.requireRole("arbiter"));

  const me = (req) => repos.users.byId(req.user.id);

  // Flagged or disputed milestones on this arbiter's jobs, with the latest risk reason.
  router.get("/arbiter/queue", (req, res) => {
    res.json(repos.milestones.reviewQueue(req.user.id));
  });

  function decide(kind) {
    return wrap(async (req, res) => {
      const m = repos.milestones.byId(req.params.id);
      const job = m && repos.jobs.byId(m.job_id);
      if (!job || job.arbiter_id !== req.user.id) return res.status(404).json({ error: "Milestone not found" });
      try {
        const fn = kind === "release" ? chain.arbiterRelease : chain.arbiterRefund;
        const { txHash } = await fn(job.escrow_address, me(req), m.chain_index);
        const note = (req.body && req.body.note) || "";
        repos.milestones.logEvent(m.id, req.user.id, kind === "release" ? "arbiter_released" : "arbiter_refunded", note, txHash);
        notifications.notify(job.client_id, `Arbiter decision on "${m.title}": ${kind}`, `#/job/${job.id}`);
        notifications.notify(job.freelancer_id, `Arbiter decision on "${m.title}": ${kind}`, `#/job/${job.id}`);
        const updated = await sync(m, job);
        await finishIfDone(job);
        res.json(updated);
      } catch (err) {
        chainError(res, err);
      }
    });
  }

  router.post("/arbiter/milestones/:id/release", decide("release"));
  router.post("/arbiter/milestones/:id/refund", decide("refund"));

  function pauseRoute(paused) {
    return wrap(async (req, res) => {
      const job = repos.jobs.byId(req.params.id);
      if (!job || job.arbiter_id !== req.user.id || !job.escrow_address) {
        return res.status(404).json({ error: "Job not found" });
      }
      try {
        await (paused ? chain.pause : chain.unpause)(job.escrow_address, me(req));
        // Read the state back from the contract and keep a copy for the arbiter's job list.
        const now = await chain.isPaused(job.escrow_address);
        repos.jobs.setPaused(job.id, now);
        res.json({ job_id: job.id, paused: now });
      } catch (err) {
        chainError(res, err);
      }
    });
  }

  router.post("/arbiter/jobs/:id/pause", pauseRoute(true));
  router.post("/arbiter/jobs/:id/unpause", pauseRoute(false));

  return router;
};
