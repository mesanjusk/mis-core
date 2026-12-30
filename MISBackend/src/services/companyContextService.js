// Which company a request works for.
//
// One MIS database holds one company, so its id is kept in that database and
// made the first time it is needed. Records that belong to a company carry this
// id already; if one database ever serves several companies, only `companyOf`
// changes, to read the company from the signed-in user. It is never taken from
// what the browser sends.
const { randomUUID } = require("crypto");
const { AppSetting } = require("../repositories/appSetting");

const KEY = "company_context";

/** The id, or "" when no company was set up yet. Writes nothing. */
const knownCompany = async () => (await AppSetting.getSetting(KEY, null))?.company_uuid || "";

async function currentCompany() {
  const known = await knownCompany();
  if (known) return known;
  try {
    await AppSetting.updateOne(
      { key: KEY },
      { $setOnInsert: { value: { company_uuid: randomUUID() }, description: "The company this database belongs to. Do not change: ledger groups carry this id." } },
      { upsert: true }
    );
  } catch (err) {
    if (err?.code !== 11000) throw err; // another server was first
  }
  return knownCompany();
}

const companyOf = (_req) => currentCompany();

/** Sets req.companyUuid. Use after requireAuth. */
const companyContext = async (req, _res, next) => {
  try { req.companyUuid = await companyOf(req); return next(); } catch (err) { return next(err); }
};

module.exports = { KEY, knownCompany, currentCompany, companyContext };
