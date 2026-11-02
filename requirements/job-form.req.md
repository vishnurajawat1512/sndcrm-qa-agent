# Requirement: Create job – client, job type, source, description, schedule (2h default), team member
route: /jobs/new-jobs
## Must have
- heading "Create New Job"
- combobox "Type client name, company, or email"
- input "First Name" required
- input "Phone" required
- combobox "Search and select job type" 
- combobox "Search and select job source"
- input "Job Description" editable
- input "Enter full address" editable
- text "Start Date"
- text "Start Time"
- text "End Date"
- text "End Time"
- text "Assign Team Member"
- button "Create Job" enabled
