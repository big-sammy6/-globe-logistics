'use strict';
const STATUSES = {
  booked: 'Booking created',
  received: 'Shipment received',
  processing: 'Processing',
  picked_up: 'Picked up',
  in_transit: 'In transit',
  sorting_facility: 'Arrived at sorting facility',
  customs: 'Customs clearance',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  delivery_attempted: 'Delivery attempted',
  delayed: 'Delayed',
  returned: 'Returned',
  cancelled: 'Cancelled',
};
// Statuses staff can post as tracking updates
const UPDATE_STATUSES = Object.keys(STATUSES).filter((s) => !['booked', 'cancelled'].includes(s));
const DRIVER_STATUSES = ['picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'delivery_attempted', 'delayed'];
const CLOSED = ['delivered', 'returned', 'cancelled'];
// GPS is recorded and shown only while a parcel is actually moving with the driver
const MOVING = ['picked_up', 'in_transit', 'out_for_delivery', 'delivery_attempted', 'delayed'];
const CATEGORIES = ['Documents', 'Electronics', 'Clothing & textiles', 'Food (non-perishable)', 'Health & beauty',
  'Household goods', 'Machinery & parts', 'Other'];

const COUNTRY_CODES = ('AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM '
  + 'CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FR GA GB GD GE GH GM GN GQ GR GT GW GY HK HN HR HT HU ID IE '
  + 'IL IN IQ IR IS IT JM JO JP KE KG KH KM KN KR KW KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MK ML MM MN MR MT MU MV '
  + 'MW MX MY MZ NA NE NG NI NL NO NP NZ OM PA PE PG PH PK PL PT PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST '
  + 'SV SY SZ TD TG TH TJ TL TM TN TO TR TT TW TZ UA UG US UY UZ VC VE VN VU WS YE ZA ZM ZW').split(' ');

const names = new Intl.DisplayNames(['en'], { type: 'region' });
const COUNTRIES = COUNTRY_CODES.map((code) => ({ code, name: names.of(code) })).sort((a, b) => a.name.localeCompare(b.name));
const countryName = (code) => (COUNTRY_CODES.includes(code) ? names.of(code) : code);

module.exports = { STATUSES, UPDATE_STATUSES, DRIVER_STATUSES, CLOSED, MOVING, CATEGORIES, COUNTRY_CODES, COUNTRIES, countryName };
