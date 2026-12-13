# Notes for Athom review

Paste the text below into the review notes when submitting the version at
https://tools.developer.homey.app.

---

**Why the app uses the `homey:manager:api` permission**

Home Add-ons collects house-wide functions that work across devices from other apps. Each part is off until the user sets it up in the app settings:

1. **Night mode and privacy mode**: lists devices and zones so the user can choose which lights, speakers and cameras are affected, turns the selected devices off at bedtime, and saves and restores light scenes as moods. For cameras it runs the camera app's own Flow action to change recording mode.
2. **Stays**: reads the home/away and asleep state of Homey users to record who stays in the house night by night.
3. **Power consumption per device**: reads `measure_power` and `meter_power` from devices to show consumption per device and per circuit.
4. **System status**: reads CPU load, memory, storage, uptime and the number of devices that are offline, and shows them as sensors.

**`homey:app:no.kristo.alarm` and `homey:app:no.kristo.kienergi`** let night mode set the mode in Home Alarm, and let the charging overview use data from Strømstyrer, when those apps are installed. Both are optional.

The app only lists devices in its settings page so the user can choose. No data leaves the local network because of this permission.
