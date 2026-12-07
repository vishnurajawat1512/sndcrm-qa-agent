@ui @regression @session
Feature: Logging out and access by role
  Logging out must end the session in the browser and on the server. Admin-only Settings pages
  must turn a Dispatcher away even when the address is typed in directly.

  # Uses a fresh sign-in (not the cached session) so logging out cannot affect other scenarios.
  # Open bug SCRUM-476 (1 Dec 2026): the logout request fails with 401 and the token keeps working.
  @logout @noauth
  Scenario: Logging out ends the session
    Given I am on the login page
    When I log in as "dispatch"
    Then I should land on the dashboard
    When I log out from the profile menu
    Then I should be on the login page
    When I open the "/jobs" route directly
    Then I should be asked to log in again
    And the API should no longer accept the token from before logging out

  @role:dispatch
  Scenario Outline: A Dispatcher who opens <page> by its address sees Access Denied
    Given I am logged in as "dispatch"
    Then the "<route>" route should show Access Denied

    Examples:
      | page                  | route                       |
      | Timesheets            | /settings/timesheets        |
      | Job Types             | /settings/job-types         |
      | Job Sources           | /settings/job-sources       |
      | Roles & Permissions   | /settings/roles-permissions |
      | Team                  | /teams                      |
      | Activity Log          | /settings/activity          |
      | Departments           | /settings/departments       |
      | Message Templates     | /settings/message-templates |

  Scenario Outline: An Admin can open <page>
    Given I am logged in as "admin"
    Then the "<route>" route should open without Access Denied

    Examples:
      | page                  | route                       |
      | Timesheets            | /settings/timesheets        |
      | Job Types             | /settings/job-types         |
      | Job Sources           | /settings/job-sources       |
      | Roles & Permissions   | /settings/roles-permissions |
      | Team                  | /teams                      |
      | Activity Log          | /settings/activity          |
      | Departments           | /settings/departments       |
      | Message Templates     | /settings/message-templates |
