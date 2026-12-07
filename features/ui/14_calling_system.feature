@ui @regression @calling
Feature: Calling System module – Phone page (SCRUM-434)
  Call history, recordings, transcripts, Today figures, departments, numbers and the Blocked &
  Do-Not-Call lists on the Phone page, plus blocking from a client's page (SCRUM-338).

  Background:
    Given I am logged in as "admin"

  Scenario: Phone page lists calls with recording controls
    Given I open the "Calls" page
    Then the Phone page should list calls with the columns "Status, Department, Direction, From, To, Time, Duration, Recording"
    And a recorded call should offer Listen, Download and Transcript

  # By design (SCRUM-446, closed 1 Dec 2026). Excluded from the profiles.
  @by-design
  Scenario: Phone page shows a number assigned to the franchisee (SCRUM-327, SCRUM-341)
    Given I open the "Calls" page
    Then the number under the Phone heading should be assigned to the franchisee

  Scenario: Phone page "Today" figures show today's calls
    Given I open the "Calls" page
    Then the Phone page's Today figures should match today's call metrics

  Scenario: A call transcript shows the conversation and its AI summary (SCRUM-429)
    Given I open the "Calls" page
    Then the first recorded call's transcript should show the conversation and an AI summary

  Scenario: Calls can be filtered by department
    Given I open the "Calls" page
    Then the Department filter should offer the franchisee's departments
    And filtering the Phone page by the first department should show only that department's calls

  Scenario: The current page of calls can be exported
    Given I open the "Calls" page
    Then exporting the current page of calls should download a file

  Scenario Outline: Phone page "<section>" section opens
    Given I open the "Calls" page
    When I open the "<section>" section of the Phone page
    Then the "<section>" section should show its content
    And no backend errors should have occurred

    Examples:
      | section       |
      | Phone numbers |
      | Call masking  |
      | Inventory     |
      | Blocked & DND |

  Scenario: Phone numbers section has exactly one default number
    Given I open the "Calls" page
    When I open the "Phone numbers" section of the Phone page
    Then the Phone numbers section should show exactly one default number

  Scenario Outline: A number can be added to "<list>" from the Phone page (SCRUM-338)
    Given I open the "Calls" page
    When I add an unused number to "<list>" from the Phone page
    Then the "<list>" list should show that number

    Examples:
      | list            |
      | Blocked callers |
      | Do not call     |

  Scenario: Blocking a caller from the client page adds them to Blocked callers (SCRUM-338)
    Given a service area exists for zip "90012"
    And I create a client via the API with a unique mobile number
    When I open that client's page
    And I press "Block caller" on the client page
    Then the client page should offer "Unblock caller"
    And the client should be blocked in its caller list status
    And the Phone page's "Blocked callers" list should show the client's number
    When I open that client's page
    And I press "Unblock caller" on the client page
    Then the client should be unblocked in its caller list status
    And the Phone page's "Blocked callers" list should omit the client's number

  Scenario: Marking a client Do Not Call from the client page blocks outbound calls (SCRUM-338)
    Given a service area exists for zip "90012"
    And I create a client via the API with a unique mobile number
    When I open that client's page
    And I press "Mark as do not call" on the client page
    Then the client should be do-not-call in its caller list status
    And an outbound call to the client's number should be blocked
    And the Phone page's "Do not call" list should show the client's number
