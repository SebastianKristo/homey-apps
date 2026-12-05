A complete burglar alarm for Homey, built for Ring Keypad (2nd gen), Aqara door/window sensors and UniFi Protect cameras – but it works with any sensor in Homey.

Modes: Off, Home (partially armed, e.g. at night) and Away (fully armed), with exit and entry delays.

Ring Keypad: pair the keypad directly with this app (Z-Wave). Enter your code and press Home, Away or Disarm. The keypad shows the current mode, counts down exit/entry delays, sounds its siren on alarm and blinks red on a wrong code. Keypads paired with another app can still be used through the "Handle keypad code" Flow card.

Dropout protection: Zigbee sensors (especially Aqara) sometimes drop off the network and report "open" when they reconnect. This app never lets such a report trigger the alarm on its own:
- Sensors that are offline are ignored, and you are notified if they stay offline.
- Reports right after a sensor reconnects, or from an unknown state, are treated as suspicious.
- Sensors marked "Confirm" (default for Aqara) need a second sensor to react before the siren starts.
Suspicious or unconfirmed activity sends a warning notification instead of sounding the alarm.

Notifications: arming and disarming (who and how), alarm, entry delay, unconfirmed activity, wrong codes, tamper, sensors offline and low battery. Sent to the Homey timeline and as push notifications to selected users.

Cameras: a snapshot is taken from the chosen cameras when the alarm goes off. Use it with the "Camera snapshot from alarm is ready" Flow card.

Camera privacy (UniFi Protect): chosen cameras show a black image while the alarm is off. Privacy is turned off when the alarm is armed (per camera for Home and/or Away) and always when the alarm goes off, then back on when it is disarmed. Requires the UniFi Protect app, and either a Homey API key with Flow access or two Flows per camera using the "[camera] should show [black/normal image]" card.

Flow cards for arming, disarming, alarm, delays, panic buttons and sensor status, so you can turn on lights, play sounds or send messages.
