// Data access for user accounts. Routes call these functions instead of writing SQL.
module.exports = function usersRepository(db) {
  const byId = (id) => db.prepare("SELECT * FROM users WHERE id = ?").get(id);

  return {
    byId,
    byEmail: (email) => db.prepare("SELECT * FROM users WHERE email = ?").get(email),
    emailExists: (email) => Boolean(db.prepare("SELECT 1 FROM users WHERE email = ?").get(email)),

    // DEV ONLY: the next free local-chain account index (see services/chain.js).
    nextDevWalletIndex: () => (db.prepare("SELECT MAX(dev_wallet_index) AS m FROM users").get().m || 0) + 1,

    create({ email, passwordHash, role, fullName, walletAddress, devWalletIndex }) {
      const info = db
        .prepare(
          `INSERT INTO users (email, password_hash, role, full_name, wallet_address, dev_wallet_index)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(email, passwordHash, role, fullName, walletAddress, devWalletIndex);
      return byId(info.lastInsertRowid);
    },

    updateProfile(id, { fullName, bio, skills }) {
      db.prepare("UPDATE users SET full_name = ?, bio = ?, skills = ? WHERE id = ?").run(fullName, bio, skills, id);
      return byId(id);
    },

    freelancerById: (id) => db.prepare("SELECT * FROM users WHERE id = ? AND role = 'freelancer'").get(id),
    allFreelancers: () => db.prepare("SELECT * FROM users WHERE role = 'freelancer' ORDER BY id").all(),

    // The platform assigns an arbiter to each new job: the one with the fewest jobs in progress.
    arbiterWithFewestJobs: () =>
      db
        .prepare(
          `SELECT u.* FROM users u LEFT JOIN jobs j ON j.arbiter_id = u.id AND j.status = 'in_progress'
           WHERE u.role = 'arbiter' GROUP BY u.id ORDER BY COUNT(j.id), u.id LIMIT 1`
        )
        .get(),
  };
};
