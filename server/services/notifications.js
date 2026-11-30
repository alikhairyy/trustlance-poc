// Notifications (FR16). Stored per user with a link to the page they are about, shown in the
// app's bell menu with an unread count. Email delivery is not built yet: it needs a mail service.
function makeNotifications(repos) {
  function notify(userId, message, link = "") {
    if (userId) repos.conversations.addNotification(userId, message, link);
  }
  return { notify };
}

module.exports = { makeNotifications };
