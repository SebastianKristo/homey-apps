# Notes for Athom review

Paste the text below into the review notes when submitting the version at
https://tools.developer.homey.app.

---

**Why the app uses the `homey:manager:api` permission**

Home Alarm is a burglar, fire and water alarm that uses the sensors the user already has in Homey, from any app. That is only possible through the Homey API:

1. **Sensors**: the app lists devices and zones so the user can choose sensors per alarm mode. It subscribes to `alarm_contact`, `alarm_motion`, `alarm_vibration`, `alarm_occupancy` and `alarm_presence`, and to smoke, heat and water alarms, on the sensors the user selected. It also notices when a selected sensor stops reporting.
2. **Sirens and lights**: when the alarm goes off, the app writes `onoff` on the sirens, lights and valves the user selected, and turns them off again when the alarm is cleared.
3. **Privacy mode (optional)**: if the user enters their own API key in the settings, the app can run the camera app's own Flow action to pause recording on the cameras the user selected while the alarm is disarmed. Without a key this feature does nothing.

The app only lists devices in its settings page so the user can choose. No data leaves the local network because of this permission.
