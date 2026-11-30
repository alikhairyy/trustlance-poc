// The data-access layer. Every SQL statement the API runs lives in these repositories;
// routes and services call their functions and never touch the database directly.
//
//   repos.users          accounts
//   repos.jobs           jobs and proposals
//   repos.milestones     milestones, their history and AI risk assessments
//   repos.market         portfolio items, packages, ratings for public pages
//   repos.conversations  reviews, messages, read markers, attachments, notifications
function makeRepositories(db) {
  return {
    users: require("./users")(db),
    jobs: require("./jobs")(db),
    milestones: require("./milestones")(db),
    market: require("./market")(db),
    conversations: require("./conversations")(db),
  };
}

module.exports = { makeRepositories };
