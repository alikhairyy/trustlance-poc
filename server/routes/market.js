// Freelancer portfolios and packages.
//
// Public (no login): the freelancer directory, each freelancer's profile page with their
// portfolio and packages, and the featured packages on the landing page.
// Freelancers manage their own portfolio items and packages.
// Clients buy a package: that creates a job with one escrowed milestone per case,
// with no proposal step (the package's price and scope are already agreed).
const express = require("express");
const { wrap, cleanEth, cleanText, isWebUrl, toWei, fromWei } = require("./util");

const MAX_PORTFOLIO = 30;
const MAX_PACKAGES = 10;

module.exports = function marketRoutes({ repos, chain, auth, notifications }) {
  const { market, users, jobs } = repos;
  const router = express.Router();

  // ---- public ----

  const publicProfile = (u) => ({
    id: u.id,
    full_name: u.full_name,
    bio: u.bio || "",
    skills: u.skills || "",
    member_since: u.created_at,
  });

  // Directory with search: ?q= (name, skills, bio, package titles), ?max_price= (cheapest package in ETH),
  // ?min_rating=, ?sort= rating | price | jobs (default: rating, then completed jobs).
  router.get("/public/freelancers", (req, res) => {
    let list = market.directoryRows().map(({ user: u, packages: pkgs, portfolioCount, completedJobs, rating, reviews }) => {
      const prices = pkgs.map((p) => toWei(p.price_eth));
      return {
        ...publicProfile(u),
        rating,
        reviews,
        portfolio_count: portfolioCount,
        packages: pkgs.length,
        completed_jobs: completedJobs,
        from_eth: prices.length ? fromWei(prices.reduce((a, b) => (b < a ? b : a))) : null,
        _search: `${u.full_name} ${u.skills} ${u.bio} ${pkgs.map((p) => p.title).join(" ")}`.toLowerCase(),
      };
    });
    const q = String(req.query.q || "").trim().toLowerCase();
    if (q) list = list.filter((f) => q.split(/\s+/).every((word) => f._search.includes(word)));
    const maxPrice = cleanEth(req.query.max_price);
    if (maxPrice) list = list.filter((f) => f.from_eth && toWei(f.from_eth) <= toWei(maxPrice));
    const minRating = Number(req.query.min_rating);
    if (minRating > 0) list = list.filter((f) => f.rating !== null && f.rating >= minRating);
    const sort = String(req.query.sort || "rating");
    const price = (f) => (f.from_eth ? Number(f.from_eth) : Infinity);
    list.sort(
      sort === "price" ? (a, b) => price(a) - price(b)
        : sort === "jobs" ? (a, b) => b.completed_jobs - a.completed_jobs
        : (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.completed_jobs - a.completed_jobs || b.portfolio_count - a.portfolio_count
    );
    res.json(list.map(({ _search, ...f }) => f));
  });

  router.get("/public/freelancers/:id", (req, res) => {
    const u = users.freelancerById(req.params.id);
    if (!u) return res.status(404).json({ error: "Freelancer not found" });
    // Reviews show the reviewer's first name only, so clients are not exposed on a public page.
    const reviews = market.reviewsReceived(u.id).map((r) => ({ ...r, reviewer: String(r.reviewer).split(" ")[0] }));
    res.json({
      ...publicProfile(u),
      ...market.ratingOf(u.id),
      completed_jobs: jobs.countCompletedFor(u.id),
      portfolio: market.portfolioFor(u.id),
      packages: market.activePackagesFor(u.id),
      review_list: reviews,
    });
  });

  router.get("/public/packages", (req, res) => {
    res.json(market.featuredPackages());
  });

  // ---- a freelancer's own portfolio ----

  router.get("/me/portfolio", auth.requireAuth, auth.requireRole("freelancer"), (req, res) => {
    res.json(market.portfolioFor(req.user.id));
  });

  router.post("/me/portfolio", auth.requireAuth, auth.requireRole("freelancer"), (req, res) => {
    const b = req.body || {};
    const title = cleanText(b.title, 120);
    const description = String(b.description ?? "").trim();
    const link = String(b.link ?? "").trim();
    const result = String(b.result ?? "").trim();
    if (!title) return res.status(400).json({ error: "A title is required (max 120 characters)" });
    if (description.length > 2000 || result.length > 120) {
      return res.status(400).json({ error: "Description is limited to 2000 characters and the result to 120" });
    }
    if (link && (!isWebUrl(link) || link.length > 2000)) {
      return res.status(400).json({ error: "The link must start with http:// or https://" });
    }
    if (market.portfolioCount(req.user.id) >= MAX_PORTFOLIO) return res.status(409).json({ error: `A portfolio holds at most ${MAX_PORTFOLIO} items` });
    res.status(201).json(market.addPortfolioItem({ freelancerId: req.user.id, title, description, link, result }));
  });

  router.delete("/me/portfolio/:id", auth.requireAuth, auth.requireRole("freelancer"), (req, res) => {
    const item = market.portfolioItem(req.params.id);
    if (!item || item.freelancer_id !== req.user.id) return res.status(404).json({ error: "Portfolio item not found" });
    market.deletePortfolioItem(item.id);
    res.json({ deleted: item.id });
  });

  // ---- a freelancer's own packages ----

  router.get("/me/packages", auth.requireAuth, auth.requireRole("freelancer"), (req, res) => {
    res.json(market.packagesFor(req.user.id));
  });

  router.post("/me/packages", auth.requireAuth, auth.requireRole("freelancer"), (req, res) => {
    const b = req.body || {};
    const title = cleanText(b.title, 120);
    const description = String(b.description ?? "").trim();
    const price = cleanEth(b.price_eth);
    const cases = Number(b.cases);
    const days = b.delivery_days === undefined || b.delivery_days === "" ? 30 : Number(b.delivery_days);
    if (!title || !price) return res.status(400).json({ error: "A title (max 120 characters) and a positive price_eth are required" });
    if (!Number.isInteger(cases) || cases < 1 || cases > 12) return res.status(400).json({ error: "cases must be a whole number from 1 to 12" });
    if (!Number.isInteger(days) || days < 1 || days > 365) return res.status(400).json({ error: "delivery_days must be from 1 to 365" });
    if (description.length > 2000) return res.status(400).json({ error: "Description is limited to 2000 characters" });
    if (toWei(price) > toWei("1000000")) return res.status(400).json({ error: "Price cannot be more than 1,000,000 ETH" });
    if (market.activePackageCount(req.user.id) >= MAX_PACKAGES) return res.status(409).json({ error: `At most ${MAX_PACKAGES} active packages` });
    res.status(201).json(market.addPackage({ freelancerId: req.user.id, title, description, cases, price, days }));
  });

  // Turn a package off or on. Jobs already bought from it are not affected.
  router.put("/me/packages/:id", auth.requireAuth, auth.requireRole("freelancer"), (req, res) => {
    const pkg = market.pkgById(req.params.id);
    if (!pkg || pkg.freelancer_id !== req.user.id) return res.status(404).json({ error: "Package not found" });
    const active = req.body && req.body.active;
    if (typeof active !== "boolean") return res.status(400).json({ error: "Send active: true or false" });
    res.json(market.setPackageActive(pkg.id, active));
  });

  // ---- a client buys a package ----

  router.post(
    "/packages/:id/buy",
    auth.requireAuth,
    auth.requireRole("client"),
    wrap(async (req, res) => {
      const pkg = market.activePkg(req.params.id);
      if (!pkg) return res.status(404).json({ error: "Package not found or no longer offered" });
      const arbiter = users.arbiterWithFewestJobs();
      if (!arbiter) return res.status(503).json({ error: "No arbiter is available yet" });
      const client = users.byId(req.user.id);
      const freelancer = users.byId(pkg.freelancer_id);

      // One escrow contract for the job, then one milestone per case. The price is split
      // evenly in wei; any remainder goes on the last case so the total is exact.
      const { address } = await chain.deployEscrow(client, freelancer, arbiter);
      const total = toWei(pkg.price_eth);
      const each = total / BigInt(pkg.cases);
      const amounts = Array.from({ length: pkg.cases }, (_, i) => (i === pkg.cases - 1 ? total - each * BigInt(pkg.cases - 1) : each));

      const jobId = jobs.createFromPackage({ clientId: client.id, pkg, freelancer, arbiterId: arbiter.id, escrowAddress: address });

      for (let i = 0; i < amounts.length; i++) {
        const amount = fromWei(amounts[i]);
        const { chainIndex, txHash } = await chain.addMilestone(address, client, amount);
        const mId = repos.milestones.create({ jobId, chainIndex, title: `Case ${i + 1} of ${pkg.cases}`, amount });
        repos.milestones.logEvent(mId, client.id, "created", `${amount} ETH (package "${pkg.title}")`, txHash);
      }
      notifications.notify(freelancer.id, `${client.full_name} bought your package "${pkg.title}"`, `#/job/${jobId}`);
      res.status(201).json(jobs.byId(jobId));
    })
  );

  return router;
};
