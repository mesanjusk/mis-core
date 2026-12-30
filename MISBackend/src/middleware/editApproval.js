// Stops an edit before its route: refused for staff, kept for the super admin
// when an admin makes it. The rules are in services/editApprovalService.js.
const { requireAuth } = require("./auth");
const { checkEdit, ruleFor } = require("../services/editApprovalService");

function editApproval(req, res, next) {
  if (!["PUT", "PATCH", "DELETE"].includes(req.method) || !ruleFor(req.method, req.path)) return next();
  return requireAuth(req, res, async (authError) => {
    if (authError) return next(authError);
    try {
      const { editGroup } = req.query || {};
      const answer = await checkEdit({
        method: req.method, path: req.path, url: req.originalUrl, body: req.body, user: req.user, group: typeof editGroup === "string" ? editGroup : "",
        isJson: !/^multipart\//i.test(req.headers["content-type"] || ""),
      });
      if (!answer) return next();
      const { status, ...body } = answer;
      return res.status(status).json({ success: false, ...body });
    } catch (error) { return next(error); }
  });
}

module.exports = editApproval;
