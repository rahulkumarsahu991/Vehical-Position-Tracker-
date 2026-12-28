/* =====================================================================
 * Daman Group — Vehicle Position Tracker · settings
 *
 * SHEET_ID / CALLING_GID: the Google Sheet and its "Calling Sheet" tab.
 *   The sheet must be shared as "Anyone with the link → Viewer"
 *   (the website reads the vehicles straight from it).
 *
 * APPS_SCRIPT_URL: after deploying Code.gs as a Web App, paste the
 *   "/exec" URL between the quotes. Left empty (""), programs given on
 *   the website are saved only in this browser (not shared with others).
 * ===================================================================== */
window.VPT_CONFIG = {
  COMPANY: "Daman Group",
  APP_NAME: "Vehicle Position Tracker",

  SHEET_ID: "1YpK_o9T-3SF_j8Z4hpMsukJDF5IFnDvfDZKPMLMZRLc",
  CALLING_GID: "211120940",

  // Fastest + freshest: the Calling Sheet of the Fleet sheet itself (no IMPORTRANGE delay). Since 1 Dec 2026 that is a
  // NEW sheet (1tIhN7AJ…, private) read from its "Publish to web" CSV (≈1 s; Google refreshes it within a few
  // minutes); then the sheet itself (works only if it is shared), then the copy above (SHEET_ID / CALLING_GID).
  // DATE_ORDER: how that sheet writes dates. (Old Fleet sheet, no longer used: 1wgG2K9phHMQPvIskvXF1OBHxNHFk8pegrKCi0hvuF6U)
  CALLING_SOURCE: {
    PUB_CSV: "https://docs.google.com/spreadsheets/d/e/2PACX-1vRJU8dbfeCb4mF_--EAIhxkzp7ar8WfPDhGuk3HN_jhTiIE21GxLvJl9UIt1kC0rCyr2JANQKuJeczv/pub?gid=855099761&single=true&output=csv",
    SHEET_ID: "1tIhN7AJmsuHtq7NC9aa6LjXxs1GpacM0dU1lfxUfnIQ", GID: "855099761", DATE_ORDER: "DMY"
  },
  RH_GID: "853440745",      // R&H tab: repair date + reason for the Caller wise print
  TUN_GID: "482471806",     // "T,U&N" tab: the U&N print for All callers is this tab, as the sheet shows it
  TLR_GID: "872282533",     // "T,L&R" tab: the L&R print for All callers (page 1 Loading, page 2 Running + Empty Running)
  RH_GID: "853440745",      // "R&H" tab: the R&H print for All callers
  // "2Days" print (v107): the sheet's "2D R&H", "2D U&N" and "2D L&R" tabs, one after the other, as the sheet shows them
  D2_RH_GID: "466345283",   // "2D R&H" tab
  D2_UN_GID: "849036597",   // "2D U&N" tab
  D2_LR_GID: "859390603",   // "2D L&R" tab
  DHAN_GID: "49718785",     // "DHAN  TRIPS" tab: the "Dhan Trips" print (v126), all callers

  // "Pending calls" button: caller-wise calls from the Dashboard tab of the (new) Fleet sheet — its published CSV first
  CALLS_PUB_CSV: "https://docs.google.com/spreadsheets/d/e/2PACX-1vRJU8dbfeCb4mF_--EAIhxkzp7ar8WfPDhGuk3HN_jhTiIE21GxLvJl9UIt1kC0rCyr2JANQKuJeczv/pub?gid=1316490922&single=true&output=csv",
  CALLS_SHEET_ID: "1tIhN7AJmsuHtq7NC9aa6LjXxs1GpacM0dU1lfxUfnIQ",
  CALLS_GID: "1316490922",
  CALLS_REFRESH_SECONDS: 60,

  // "store" tab of the calling history sheet (every call ever recorded): a Loading vehicle's details show since when
  // it is loading (the first call of the "Loading" calls it is in now)
  STORE: { SHEET_ID: "1l49Y4mPk9f7snYs2o7eK9ta1UMlBR5_6yXOQpkXi8QY", GID: "0" },

  APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbwnifG3RsawGDBd7jYMywoNM75vWDlP6SgTRK_ceLdHr1tbhwX476fTyPoUeTJ1y53d/exec",

  // Diesel Approval System (diesel-form.vercel.app): "Last Refuelling" in a vehicle's live GPS panel. Its answer for one
  // vehicle has the approved fillings and the ones written in the pump sheet; it is only read. "" = not shown
  DIESEL_URL: "https://script.google.com/macros/s/AKfycbybGePj0rLOxG_xdK-XjXtipxm_izdiozm9rgWbKTsY7L7XbFhSrzgs86JNCWvxO-0ipw/exec",

  REFRESH_SECONDS: 15,  // check the Google Sheet for changes every N seconds (live sync)
  PROGRAM_DAYS: 3,      // programs older than this are not shown

  // Names shown in "Who are you?" besides the callers found in the sheet
  EXTRA_USERS: ["Director", "Manager"],

  // Director → Manager → caller: the Director's programs / remarks go to the Manager first, the Manager
  // sends them on to the vehicle's caller (same names as CONFIG.FLOW in Code.gs).
  FLOW: { TOP: "Director", MID: "Manager" },
  PROGRAM_TAB: "Programs",   // tabs Code.gs writes; the website reads them straight from the sheet
  MESSAGE_TAB: "Messages"
};
