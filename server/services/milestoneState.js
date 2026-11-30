// Keeps the database in step with the escrow contract, which is the source of truth for money.
const { toWei } = require("../routes/util");

function makeMilestoneState({ chain, repos }) {
  // Reads the milestone back from its contract and copies status, flag, appeal and deadline.
  async function sync(m, job) {
    const s = await chain.readMilestone(job.escrow_address, m.chain_index);
    return repos.milestones.mirrorChainState(m.id, s);
  }

  // A job completes by itself only when nothing is open AND the whole budget has been paid out.
  // Otherwise (for example after milestone 1 of 2) it stays in progress, so the client can add the
  // next milestone, or close the job early with POST /jobs/:id/complete.
  async function finishIfDone(job) {
    if (repos.milestones.openCount(job.id) > 0) return;
    if (repos.milestones.paidWei(job.id) >= toWei(job.budget_eth)) repos.jobs.markCompleted(job.id);
  }

  return { sync, finishIfDone };
}

module.exports = { makeMilestoneState };
