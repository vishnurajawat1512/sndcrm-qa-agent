@ui @regression @navigation
Feature: Navigation
  Every sidebar entry opens its page, and the "Create new" menu opens the job form.

  Background:
    Given I am logged in as "admin"

  Scenario Outline: Sidebar "<section>" opens the <page> page
    When I navigate to "<section>" from the sidebar
    Then the "<section>" section should be open
    And the "<page>" page should be displayed

    Examples:
      | section       | page          |
      | Schedule      | Schedule      |
      | Phone         | Calls         |
      | Messaging     | Messaging     |
      | Jobs          | Jobs          |
      | Clients       | Clients       |
      | My Timesheet  | My Timesheet  |
      | Timesheets    | Timesheets    |
      | Service Areas | Service Areas |
      | Reports       | Reports       |

  Scenario: "Create new" menu opens the job form
    When I open "Job" from the "Create new" menu
    Then the "Job Form" page should be displayed
