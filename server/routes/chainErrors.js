// Maps errors from the escrow contract to HTTP answers the UI can show.
const MESSAGES = {
  ReleaseHeldForReview: [409, "Payment is held for arbiter review (risk flag, up to 7 days)"],
  WrongStatus: [409, "The milestone is not in the right state for this action"],
  AlreadyAppealed: [409, "This flag was already appealed"],
  NotFlagged: [409, "Only a flagged milestone can be appealed"],
  ContractPaused: [423, "This job's contract is paused by the arbiter"],
  TextTooLong: [400, "Text is too long (max 512 bytes)"],
  NotPaused: [409, "This job's contract is not paused"],
  NotUnderReview: [409, "The arbiter can only decide flagged or disputed milestones"],
};

function chainError(res, err) {
  const [status, message] = MESSAGES[err.contractError] || [502, `Blockchain error: ${err.message}`];
  return res.status(status).json({ error: message, contract_error: err.contractError || null });
}

module.exports = { chainError };
