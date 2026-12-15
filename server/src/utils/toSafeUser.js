// Whitelists the user fields that may leave the server.
// Every auth response goes through this so passwordHash (and tokenVersion)
// can never leak, even if a future controller passes a full document or a
// lean query result that happens to include them.
const toSafeUser = (user) => {
  if (!user) {
    return null;
  }
  return {
    id: String(user._id ?? user.id),
    email: user.email,
    createdAt: user.createdAt,
  };
};

module.exports = toSafeUser;
