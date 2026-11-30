// FR1 register / login, FR2 profile, FR16 notifications list.
const express = require("express");
const { hashPassword, verifyPassword } = require("../services/passwords");
const { wrap, publicUser, cleanText } = require("./util");

const ROLES = ["client", "freelancer", "arbiter"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Emails are compared without case, so Client@demo.com and client@demo.com are one account.
const normEmail = (value) => String(value ?? "").trim().toLowerCase();

module.exports = function authRoutes({ repos, chain, auth }) {
  const router = express.Router();
  const { users, conversations } = repos;

  router.post(
    "/auth/register",
    wrap(async (req, res) => {
      const { password, role } = req.body || {};
      const email = normEmail(req.body && req.body.email);
      const full_name = cleanText(req.body && req.body.full_name, 100);
      if (!email || !password || !full_name || !ROLES.includes(role)) {
        return res.status(400).json({ error: "email, password, full_name and a valid role are required" });
      }
      if (!EMAIL.test(email) || email.length > 254) return res.status(400).json({ error: "Enter a valid email address" });
      if (String(password).length < 8) return res.status(400).json({ error: "Password must be at least 8 characters" });
      if (users.emailExists(email)) {
        return res.status(409).json({ error: "Email already registered" });
      }
      // DEV ONLY: give the user the next local-chain account as their wallet (see services/chain.js).
      const next = users.nextDevWalletIndex();
      let wallet;
      try {
        wallet = await chain.devWallet(next);
      } catch {
        return res.status(503).json({ error: "No more accounts can be created on the local test chain. Restart the app to reset it." });
      }
      const user = users.create({
        email, passwordHash: hashPassword(password), role, fullName: full_name, walletAddress: wallet.address, devWalletIndex: next,
      });
      res.status(201).json({ token: auth.sign(user), user: publicUser(user) });
    })
  );

  router.post("/auth/login", (req, res) => {
    const { password } = req.body || {};
    const email = normEmail(req.body && req.body.email);
    const user = email && users.byEmail(email);
    if (!user || !password || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: "Wrong email or password" });
    }
    res.json({ token: auth.sign(user), user: publicUser(user) });
  });

  router.get(
    "/users/me",
    auth.requireAuth,
    wrap(async (req, res) => {
      const user = users.byId(req.user.id);
      res.json({ ...publicUser(user), balance_eth: await chain.balanceEth(user.wallet_address) });
    })
  );

  router.put("/users/me", auth.requireAuth, (req, res) => {
    const { full_name, bio, skills, dev_risk_profile } = req.body || {};
    // The dataset wallet that stands in for a user's history (DEV ONLY, see walletFeatures.js) is
    // fixed when the account is seeded. Users cannot pick it, or a risky user could choose "legit".
    if (dev_risk_profile !== undefined) {
      return res.status(403).json({ error: "The risk profile cannot be changed by the user" });
    }
    const name = full_name === undefined ? undefined : cleanText(full_name, 100);
    if (full_name !== undefined && !name) return res.status(400).json({ error: "Full name cannot be empty (max 100 characters)" });
    if (String(bio ?? "").length > 2000 || String(skills ?? "").length > 300) {
      return res.status(400).json({ error: "Bio is limited to 2000 characters and skills to 300" });
    }
    const current = users.byId(req.user.id);
    const updated = users.updateProfile(req.user.id, {
      fullName: name ?? current.full_name,
      bio: bio ?? current.bio,
      skills: skills ?? current.skills,
    });
    res.json(publicUser(updated));
  });

  // Newest first, at most 50 (or ?limit=).
  router.get("/users/me/notifications", auth.requireAuth, (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    res.json(conversations.notificationsFor(req.user.id, limit));
  });

  // The bell's badge: how many are unread.
  router.get("/users/me/notifications/unread", auth.requireAuth, (req, res) => {
    res.json({ count: conversations.unreadNotifications(req.user.id) });
  });

  // Mark some ({ ids: [...] }) or all (no ids) of the user's notifications as read.
  router.post("/users/me/notifications/read", auth.requireAuth, (req, res) => {
    const ids = req.body && Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : null;
    res.json({ count: conversations.markNotificationsRead(req.user.id, ids ? ids.slice(0, 200) : null) });
  });

  return router;
};
