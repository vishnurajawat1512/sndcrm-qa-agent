@ui @regression @grids
Feature: Grids, sorting and filters (SCRUM-440)
  Every table sorts on the server with a 3-state header toggle (ascending → descending → none) and
  an arrow showing the direction (SCRUM-238 acceptance criteria, SCRUM-239 table inventory).
  Sorting applies to all data and is kept across paging and filters. Date range filters on Jobs and
  a user filter on the Activity Log (SCRUM-240).

  Background:
    Given I am logged in as "admin"

  # ---------------------------------------------------------------- 3-state toggle, arrow, server sort
  Scenario Outline: <grid>: the <column> header cycles ascending, descending and none
    When I open the grid at "<route>"
    Then the "<column>" header should cycle ascending, descending and none, sorted by the server with an arrow showing the direction

    Examples: SCRUM-238 confirmed grids
      | grid                 | route                         | column    |
      | Jobs                 | /jobs                         | Job #     |
      | Activity Log         | /settings/activity            | Timestamp |
      | Price Book (Parts)   | /settings/price-book          | Name      |
      | Reports - Jobs       | /reports/jobs-report          | Status    |
      | Reports - Commission | /reports/commissions-report   | Job #     |
      | Reports - Payments   | /reports/payments-report      | Type      |
      | Team (Users)         | /teams                        | Name      |

    Examples: SCRUM-239 remaining grids
      | grid                 | route                         | column       |
      | Clients              | /clients                      | Name         |
      | Calls                | /calls                        | Time         |
      | Phone Numbers        | /calls?tab=phone-numbers      | Phone Number |
      | Roles & Permissions  | /settings/roles-permissions   | Role         |
      | Job Types            | /settings/job-types           | Name         |
      | Job Sources          | /settings/job-sources         | Name         |
      | Service Areas        | /settings/service-areas       | Name         |
      | Reports - Sales      | /reports/sales-report         | Total        |
      | Timesheets           | /settings/timesheets          | Employee     |

  # ---------------------------------------------------------------- all data, paging, filters
  Scenario: Sorting the jobs list applies to all jobs, not just the current page
    When I open the grid at "/jobs"
    And I sort the grid by "Job #" "Desc"
    Then the first "Job #" value should be the "highest" of all rows, not just this page

  Scenario: The sort is kept when moving to the next page
    When I open the grid at "/jobs"
    And I sort the grid by "Job #" "Desc"
    And I go to the next page of the grid
    Then the next page should continue the order of the first page
    And the grid should still be sorted by "Job #" "Desc"

  Scenario: The sort is kept when a filter is applied
    When I open the grid at "/jobs"
    And I sort the grid by "Job #" "Desc"
    And I filter the jobs grid by the status tab "Pending"
    Then the grid should still be sorted by "Job #" "Desc"

  # ---------------------------------------------------------------- date range and user filters (SCRUM-240)
  Scenario: The jobs list date range filter limits jobs to the chosen dates
    Given a service area exists for zip "90012"
    And technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    And I open the "Jobs" page
    Then filtering the jobs list to "Today" "By Time Created" should list the new job
    And every job listed should have been created today

  Scenario: The Activity Log can be filtered by user
    When I open the grid at "/settings/activity"
    Then the Activity Log should have a user filter that limits rows to that user
