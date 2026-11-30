// Data access for the marketplace: portfolio items, packages and the numbers shown on public pages.
module.exports = function marketRepository(db) {
  const portfolioItem = (id) => db.prepare("SELECT * FROM portfolio_items WHERE id = ?").get(id);
  const pkgById = (id) => db.prepare("SELECT * FROM packages WHERE id = ?").get(id);

  // Everything the public directory needs in 5 statements, however many freelancers there are: the
  // freelancers, then one grouped query each for packages, portfolio counts, completed jobs and
  // ratings. (The cheapest package is found by the route in wei: price_eth is TEXT, so SQL MIN would
  // compare it as a string.)
  function computeDirectory() {
    const freelancers = db.prepare("SELECT * FROM users WHERE role = 'freelancer' ORDER BY id").all();
    const group = (rows, key = "freelancer_id") => new Map(rows.map((r) => [r[key], r]));
    const packagesBy = new Map();
    for (const p of db.prepare("SELECT * FROM packages WHERE active = 1 ORDER BY id").all()) {
      if (!packagesBy.has(p.freelancer_id)) packagesBy.set(p.freelancer_id, []);
      packagesBy.get(p.freelancer_id).push(p);
    }
    const portfolio = group(db.prepare("SELECT freelancer_id, COUNT(*) AS n FROM portfolio_items GROUP BY freelancer_id").all());
    const completed = group(
      db.prepare("SELECT freelancer_id, COUNT(*) AS n FROM jobs WHERE status = 'completed' AND freelancer_id IS NOT NULL GROUP BY freelancer_id").all()
    );
    const ratings = group(db.prepare("SELECT reviewee_id, AVG(rating) AS avg, COUNT(*) AS n FROM reviews GROUP BY reviewee_id").all(), "reviewee_id");
    return freelancers.map((u) => {
      const r = ratings.get(u.id);
      return {
        user: u,
        packages: packagesBy.get(u.id) || [],
        portfolioCount: portfolio.has(u.id) ? portfolio.get(u.id).n : 0,
        completedJobs: completed.has(u.id) ? completed.get(u.id).n : 0,
        rating: r ? Math.round(r.avg * 10) / 10 : null,
        reviews: r ? r.n : 0,
      };
    });
  }

  // The directory is cached until the next write of any kind (db.writes changes), so a new review,
  // package or completed job shows at once, and repeated visits to the landing page and the client
  // home run no queries. Money actions never read from this cache.
  let directoryCache = null;

  return {
    // ---- portfolio ----
    portfolioFor: (freelancerId) => db.prepare("SELECT * FROM portfolio_items WHERE freelancer_id = ? ORDER BY id DESC").all(freelancerId),
    portfolioCount: (freelancerId) => db.prepare("SELECT COUNT(*) AS n FROM portfolio_items WHERE freelancer_id = ?").get(freelancerId).n,
    portfolioItem,
    addPortfolioItem({ freelancerId, title, description, link, result }) {
      const info = db
        .prepare("INSERT INTO portfolio_items (freelancer_id, title, description, link, result) VALUES (?, ?, ?, ?, ?)")
        .run(freelancerId, title, description, link, result);
      return portfolioItem(info.lastInsertRowid);
    },
    deletePortfolioItem: (id) => db.prepare("DELETE FROM portfolio_items WHERE id = ?").run(id),

    // ---- packages ----
    pkgById,
    activePkg: (id) => db.prepare("SELECT * FROM packages WHERE id = ? AND active = 1").get(id),
    activePackagesFor: (freelancerId) => db.prepare("SELECT * FROM packages WHERE freelancer_id = ? AND active = 1 ORDER BY id").all(freelancerId),
    packagesFor: (freelancerId) => db.prepare("SELECT * FROM packages WHERE freelancer_id = ? ORDER BY id").all(freelancerId),
    activePackageCount: (freelancerId) => db.prepare("SELECT COUNT(*) AS n FROM packages WHERE freelancer_id = ? AND active = 1").get(freelancerId).n,
    addPackage({ freelancerId, title, description, cases, price, days }) {
      const info = db
        .prepare("INSERT INTO packages (freelancer_id, title, description, cases, price_eth, delivery_days) VALUES (?, ?, ?, ?, ?, ?)")
        .run(freelancerId, title, description, cases, price, days);
      return pkgById(info.lastInsertRowid);
    },
    setPackageActive(id, active) {
      db.prepare("UPDATE packages SET active = ? WHERE id = ?").run(active ? 1 : 0, id);
      return pkgById(id);
    },
    featuredPackages: () =>
      db
        .prepare(
          `SELECT p.*, u.full_name AS freelancer_name FROM packages p JOIN users u ON u.id = p.freelancer_id
           WHERE p.active = 1 ORDER BY p.id LIMIT 12`
        )
        .all(),

    // ---- the public freelancer directory ----
    directoryRows() {
      if (directoryCache && directoryCache.writes === db.writes) return directoryCache.rows;
      const rows = computeDirectory();
      directoryCache = { writes: db.writes, rows };
      return rows;
    },

    // ---- ratings ----
    ratingOf(freelancerId) {
      const r = db.prepare("SELECT AVG(rating) AS avg, COUNT(*) AS n FROM reviews WHERE reviewee_id = ?").get(freelancerId);
      return { rating: r.n ? Math.round(r.avg * 10) / 10 : null, reviews: r.n };
    },
    // Reviews a freelancer received, newest first, with the reviewer's full name (routes shorten it).
    reviewsReceived: (freelancerId) =>
      db
        .prepare(
          `SELECT r.rating, r.comment, r.created_at, u.full_name AS reviewer, j.title AS job_title
           FROM reviews r JOIN users u ON u.id = r.reviewer_id JOIN jobs j ON j.id = r.job_id
           WHERE r.reviewee_id = ? ORDER BY r.id DESC LIMIT 20`
        )
        .all(freelancerId),
  };
};
