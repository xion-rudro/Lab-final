function requireAuth(req, res, next) {
  const user = req.user;
  const userId = user && (typeof user === 'object' ? user._id || user.id : user);

  if (!userId) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  next();
}

module.exports = requireAuth;
