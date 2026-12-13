// All 50 states and DC. ZIP prefixes suggest a state; they do not validate
// an address, locate a store, or establish state boundaries. Explicit state
// choices always take priority. No store/stock records are generated here.
// Sources checked 2026-11-07:
// https://pe.usps.com/text/pub28/28apb.htm
// https://www.ftb.ca.gov/forms/misc/923.html (section 7)
export const US_STATES = [
  ["AL", "Alabama", [[350, 369]]],
  ["AK", "Alaska", [[995, 999]]],
  ["AZ", "Arizona", [[850, 865]]],
  ["AR", "Arkansas", [[716, 729]]],
  ["CA", "California", [[900, 961]]],
  ["CO", "Colorado", [[800, 816]]],
  ["CT", "Connecticut", [[60, 69]]],
  ["DE", "Delaware", [[197, 199]]],
  ["DC", "District of Columbia", [[200, 200], [202, 205]]],
  ["FL", "Florida", [[320, 339], [341, 349]]],
  ["GA", "Georgia", [[300, 319], [398, 399]]],
  ["HI", "Hawaii", [[967, 968]]],
  ["ID", "Idaho", [[832, 838]]],
  ["IL", "Illinois", [[600, 629]]],
  ["IN", "Indiana", [[460, 479]]],
  ["IA", "Iowa", [[500, 528]]],
  ["KS", "Kansas", [[660, 679]]],
  ["KY", "Kentucky", [[400, 427]]],
  ["LA", "Louisiana", [[700, 714]]],
  ["ME", "Maine", [[39, 49]]],
  ["MD", "Maryland", [[206, 219]]],
  ["MA", "Massachusetts", [[10, 27], [55, 55]]],
  ["MI", "Michigan", [[480, 499]]],
  ["MN", "Minnesota", [[550, 567]]],
  ["MS", "Mississippi", [[386, 397]]],
  ["MO", "Missouri", [[630, 658]]],
  ["MT", "Montana", [[590, 599]]],
  ["NE", "Nebraska", [[680, 693]]],
  ["NV", "Nevada", [[889, 898]]],
  ["NH", "New Hampshire", [[30, 38]]],
  ["NJ", "New Jersey", [[70, 89]]],
  ["NM", "New Mexico", [[870, 884]]],
  ["NY", "New York", [[4, 5], [100, 149]]],
  ["NC", "North Carolina", [[270, 289]]],
  ["ND", "North Dakota", [[580, 588]]],
  ["OH", "Ohio", [[430, 459]]],
  ["OK", "Oklahoma", [[730, 731], [734, 749]]],
  ["OR", "Oregon", [[970, 979]]],
  ["PA", "Pennsylvania", [[150, 196]]],
  ["RI", "Rhode Island", [[28, 29]]],
  ["SC", "South Carolina", [[290, 299]]],
  ["SD", "South Dakota", [[570, 577]]],
  ["TN", "Tennessee", [[370, 385]]],
  ["TX", "Texas", [[733, 733], [750, 799], [885, 885]]],
  ["UT", "Utah", [[840, 847]]],
  ["VT", "Vermont", [[50, 54], [56, 59]]],
  ["VA", "Virginia", [[201, 201], [220, 246]]],
  ["WA", "Washington", [[980, 994]]],
  ["WV", "West Virginia", [[247, 268]]],
  ["WI", "Wisconsin", [[530, 549]]],
  ["WY", "Wyoming", [[820, 831]]],
].map(([code, name, zipPrefixes]) => ({
  code, name, shortName: code === "DC" ? "Washington, DC" : name, zipPrefixes,
}));

// Rough box around each state ([south, west, north, east], degrees), from the
// places in src/data/usLocationIndex.json (US Census 2026 Gazetteer), rounded
// outward. Only used to decide which states' store lists to load for a chosen
// area; never to say which state a place is in.
export const US_STATE_BOUNDS = {
  AL: [30.2, -88.5, 35, -85], AK: [51.9, -176.6, 71.3, -130], AZ: [31.3, -114.8, 37, -109],
  AR: [33, -94.6, 36.5, -89.7], CA: [32.5, -124.3, 42, -114.2], CO: [37, -109.1, 41, -102],
  CT: [41, -73.7, 42.1, -71.8], DE: [38.4, -75.8, 39.9, -75], DC: [38.9, -77.1, 39, -77],
  FL: [24.5, -87.4, 31, -80], GA: [30.6, -85.6, 35, -80.8], HI: [19, -159.8, 22.3, -154.9],
  ID: [42, -117.1, 48.8, -111.1], IL: [37, -91.6, 42.6, -87.5], IN: [37.8, -88, 41.8, -84.8],
  IA: [40.4, -96.7, 43.5, -90.1], KS: [37, -102.1, 40, -94.6], KY: [36.5, -89.2, 39.2, -82.1],
  LA: [29.2, -94, 33.1, -89.3], ME: [43, -71, 47.4, -66.9], MD: [37.9, -79.5, 39.8, -75],
  MA: [41.2, -73.4, 42.9, -69.9], MI: [41.7, -90.2, 47.5, -82.4], MN: [43.5, -97.3, 49.4, -90.3],
  MS: [30.2, -91.5, 35, -88.1], MO: [36, -95.7, 40.6, -89.1], MT: [44.6, -116, 49, -104],
  NE: [40, -104.1, 43, -95.4], NV: [35.1, -120.1, 42, -114], NH: [42.7, -72.5, 45, -70.7],
  NJ: [38.9, -75.5, 41.3, -73.9], NM: [31.8, -109.1, 37, -103], NY: [40.5, -79.8, 45, -71.9],
  NC: [33.8, -84.1, 36.6, -75.4], ND: [45.9, -104.1, 49, -96.6], OH: [38.4, -84.9, 42, -80.5],
  OK: [33.7, -103, 37, -94.4], OR: [42, -124.5, 46.2, -116.9], PA: [39.7, -80.6, 42.3, -74.6],
  RI: [41.3, -71.9, 42.1, -71.2], SC: [32.1, -83.3, 35.2, -78.6], SD: [42.4, -104, 46, -96.4],
  TN: [34.9, -90, 36.7, -81.8], TX: [25.8, -106.7, 36.5, -93.6], UT: [37, -114.1, 42, -109.1],
  VT: [42.7, -73.4, 45.1, -71.4], VA: [36.5, -83.5, 39.4, -75.3], WA: [45.5, -124.7, 49, -117],
  WV: [37.2, -82.7, 40.7, -77.7], WI: [42.4, -92.8, 46.9, -87], WY: [41, -111.1, 45, -104],
};

// Specific five-digit exceptions take precedence over three-digit ranges.
// Territory and military ZIPs must not silently select a nearby state.
export const ZIP_STATE_EXCEPTIONS = {
  "06390": "NY", "20799": "DC", "20331": "MD", "20335": "MD",
  "20301": "VA", "20370": "VA", "20040": "VA",
  "71233": "MS", "73949": "TX", "49936": "WI", "96799": "",
};
