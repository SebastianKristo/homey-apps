'use strict';

const Homey = require('homey');

// Z-Wave-drivere bruker vanlig Homey.Driver – sammenkobling styres av "zwave" i driver.compose.json
class RingKeypadDriver extends Homey.Driver {}

module.exports = RingKeypadDriver;
