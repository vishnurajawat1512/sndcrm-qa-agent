# Requirement: Add a new service area – name, zip codes, drawn area, timezone (default Los Angeles)
route: /settings/service-areas/new-service-area
## Must have
- heading "Add New Service Area"
- input "Name" required editable
- input "Search for a city or zip code" editable
- text "Timezone"
- text "Choose color"
- button "Draw Polygon" enabled
- button "Clear All Polygons" enabled
- heading "Zip Codes in Service Area"
- button "Extract Zip Codes" enabled
- button "Create Service Area" enabled
