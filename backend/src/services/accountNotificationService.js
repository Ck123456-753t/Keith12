"use strict";

// Backwards-compatible name for existing transactional call sites. All
// platform notifications now go through the central notification service.
module.exports = require("./notificationService");