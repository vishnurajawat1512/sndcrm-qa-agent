@ui @regression @scheduling
Feature: Job Scheduling and Dispatch module – web app
  Book Job, the capacity indicator and daily-limit warning (SCRUM-287), the schedule views and
  drag-and-drop, reassigning technicians, status changes, live dashboard updates (SCRUM-300) and
  Jobs list sorting and filters. Technicians and jobs are created per scenario and removed after.

  Background:
    Given I am logged in as "admin"
    And a service area exists for zip "90012"

  # ---------------------------------------------------------------- Book Job
  Scenario: Booking a job saves every field entered on the form
    Given technician "Tech 1" can take 3 jobs a day in the service area
    And I open the "Job Form" page
    When I enter a new client with a unique mobile number on the job form
    And I choose job type "Locksmith" and the first job source
    And I enter a job description
    And I schedule the job for tomorrow at 10:00 AM
    And I choose the new service area and technician "Tech 1" on the job form
    And I create the job
    Then the saved job should match everything entered on the form
    And the job review should show the client, schedule, service area and technician

  Scenario: A job cannot be booked without a team member (SCRUM-444)
    Given technician "Tech 1" can take 3 jobs a day in the service area
    And I open the "Job Form" page
    When I enter a new client with a unique mobile number on the job form
    And I choose job type "Locksmith" and the first job source
    And I enter a job description
    And I schedule the job for tomorrow at 10:00 AM
    And I choose the new service area and leave Assign Team Member empty
    And I click Create Job
    Then the job should not be created

  Scenario: Typing a start date moves the end date with it (SCRUM-445)
    Given I open the "Job Form" page
    When I enter a new client with a unique mobile number on the job form
    And I choose job type "Locksmith" and the first job source
    And I type a start date 3 days from now at 10:00 AM
    Then the end date should follow the start date

  # ---------------------------------------------------------------- capacity (SCRUM-287)
  Scenario: The technician picker shows how many jobs each technician can still take
    Given technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    And I open the "Job Form" page
    When I enter a new client with a unique mobile number on the job form
    And I choose job type "Locksmith" and the first job source
    And I schedule the job for tomorrow at 10:00 AM
    Then the job form should offer technician "Tech 1" with 2 jobs left

  Scenario: Choosing a technician whose day is full shows the daily limit warning
    Given technician "Tech 1" can take 1 job a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    And I open the "Job Form" page
    When I enter a new client with a unique mobile number on the job form
    And I choose job type "Locksmith" and the first job source
    And I schedule the job for tomorrow at 10:00 AM
    And I choose the new service area and technician "Tech 1" on the job form
    Then the job form should warn that the daily limit is full and offer "Choose another tech" and "Assign anyway"

  Scenario: "Choose another tech" leaves the full technician unassigned
    Given technician "Tech 1" can take 1 job a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    And I open the "Job Form" page
    When I enter a new client with a unique mobile number on the job form
    And I choose job type "Locksmith" and the first job source
    And I schedule the job for tomorrow at 10:00 AM
    And I choose the new service area and technician "Tech 1" on the job form
    And I choose "Choose another tech" in the daily limit warning
    Then technician "Tech 1" should not be assigned on the job form

  Scenario: "Assign anyway" books the full technician beyond their limit
    Given technician "Tech 1" can take 1 job a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    And I open the "Job Form" page
    When I enter a new client with a unique mobile number on the job form
    And I choose job type "Locksmith" and the first job source
    And I enter a job description
    And I schedule the job for tomorrow at 10:00 AM
    And I choose the new service area and technician "Tech 1" on the job form
    And I choose "Assign anyway" in the daily limit warning
    And I create the job
    Then the job should be booked for technician "Tech 1" beyond their daily limit for tomorrow

  Scenario: Overriding the daily limit asks for a reason (SCRUM-287)
    Given technician "Tech 1" can take 1 job a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    And I open the "Job Form" page
    When I enter a new client with a unique mobile number on the job form
    And I choose job type "Locksmith" and the first job source
    And I schedule the job for tomorrow at 10:00 AM
    And I choose the new service area and technician "Tech 1" on the job form
    Then the daily limit warning should ask for a reason before assigning anyway

  Scenario: The override reason is sent and saved with the job (SCRUM-287, SCRUM-442)
    Given technician "Tech 1" can take 1 job a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    And I open the "Job Form" page
    When I enter a new client with a unique mobile number on the job form
    And I choose job type "Locksmith" and the first job source
    And I enter a job description
    And I schedule the job for tomorrow at 10:00 AM
    And I choose the new service area and technician "Tech 1" on the job form
    And I enter the override reason "QA override reason check" and choose "Assign anyway"
    And I create the job
    Then the job should be booked for technician "Tech 1" beyond their daily limit for tomorrow
    And the create-job request should send the override reason "QA override reason check"
    And the job should keep the override reason "QA override reason check"

  # Agreed after SCRUM-442 (closed 22 Nov 2026): the reason is optional ("Reason (optional)").
  Scenario: Assigning anyway with no reason books the job and stores no reason (SCRUM-287, SCRUM-442)
    Given technician "Tech 1" can take 1 job a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    And I open the "Job Form" page
    When I enter a new client with a unique mobile number on the job form
    And I choose job type "Locksmith" and the first job source
    And I enter a job description
    And I schedule the job for tomorrow at 10:00 AM
    And I choose the new service area and technician "Tech 1" on the job form
    And I leave the override reason empty and choose "Assign anyway"
    And I create the job if the form allows it
    Then the override reason should be optional and the job booked with no reason stored

  # ---------------------------------------------------------------- schedule views and drag-and-drop
  Scenario Outline: The schedule <view> view shows a booked job on its day
    Given technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    And I open the "Schedule" page
    Then the job should appear in the "<view>" view on its day with its time window

    Examples:
      | view  |
      | Day   |
      | Week  |
      | Month |

  # By design (SCRUM-443, Not Required): the Schedule does not support drag and drop.
  @by-design
  Scenario: Dragging a job on the schedule reschedules it
    Given technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    And I open the "Schedule" page
    When I drag the job 2 hours later on the schedule
    Then the job should start 2 hours later than before

  Scenario: The schedule can be filtered to one technician
    Given technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    And I open the "Schedule" page
    Then filtering the schedule by technician "Tech 1" should show only that technician's jobs

  # ---------------------------------------------------------------- assign and reassign
  Scenario: A job can be reassigned to another technician from the job page
    Given technician "Tech 2" can take 3 jobs a day in the service area
    And technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    When I reassign the job to technician "Tech 2" on the job page
    Then the job should be assigned to technician "Tech 2"

  Scenario: Reassigning to a technician whose day is full shows the daily limit warning
    Given technician "Tech 2" can take 1 job a day in the service area
    And technician "Tech 2" has 1 job booked 1 day from now
    And technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    When I reassign the job to technician "Tech 2" on the job page
    Then the job page should warn that the daily limit is full

  # ---------------------------------------------------------------- status changes
  Scenario Outline: A job can be moved <path> from the job page
    Given technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    When I open the job
    And I update the job status through "<statuses>"

    Examples:
      | path                                    | statuses                      |
      | from open to in progress to closed      | In Progress, Done             |
      | from open to cancelled                  | Cancelled                     |
      | through pending and approval to closed  | In Progress, Pending, Done Pending Approval, Done |

  # ---------------------------------------------------------------- live dashboard (SCRUM-300)
  Scenario: The dashboard updates within seconds of a job change, without a refresh
    Given technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    When I note the Job Status counts on the dashboard
    And the job is moved to "In Progress" from another session
    Then the dashboard Job Status should show the job as "In Progress" within 10 seconds without a refresh

  # ---------------------------------------------------------------- jobs list
  Scenario: The jobs list can be sorted by job number
    Given I open the "Jobs" page
    Then sorting the jobs list by "Job #" should order it ascending, then descending

  Scenario: The jobs list can be narrowed to jobs created today
    Given technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    And I open the "Jobs" page
    Then filtering the jobs list to "Today" "By Time Created" should list the new job

  Scenario: The jobs list can be filtered by technician
    Given technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    And I open the "Jobs" page
    Then filtering the jobs list by technician "Tech 1" should list only that technician's jobs
