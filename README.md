# Wetlands Monitoring, Evaluation and Learning

Dashboard for Plant One Tree's youth-led wetlands restoration initiative in Berea, Leribe, Mokhotlong and Thaba-Tseka, Lesotho.

Live at https://wetlands.plantonetree.eco

- **Sign-in:** the same username and password as yoma.plantonetree.eco. The password is never stored here; `apps-script/Code.gs` keeps only its SHA-256 fingerprint.
- **Data:** records are added on the dashboard (Add data) or sent from KoboToolbox, and saved in the Google Sheet "Wetlands Monitoring, Evaluation and Learning data (POT)", one tab per record type.
- **Backend:** `apps-script/Code.gs`, deployed as a Google Apps Script web app. Its link goes in `API_URL` in `index.html`.
- **Cost:** free (Google Sheets, Apps Script, GitHub Pages).
