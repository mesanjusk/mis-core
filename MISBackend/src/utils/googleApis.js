// The three Google services MIS uses. `require('googleapis')` loads the client of
// every Google product, which was half of the server's start-up time and memory.
const { drive, auth } = require('googleapis/build/src/apis/drive');
const { gmail } = require('googleapis/build/src/apis/gmail');
const { oauth2 } = require('googleapis/build/src/apis/oauth2');

module.exports = { google: { auth, drive, gmail, oauth2 } };
