@ui @regression @timesheet
Feature: Timesheets
  Labour cost is calculated from tracked time and the user's rate settings.

  Background:
    Given I am logged in as "admin"

  Scenario: Timesheet entries show cost consistent with duration and rate
    Given I open the "Timesheets" page
    Then the timesheet table should show the columns "Employee, Clock In, Clock Out, Duration, Rate, Status, Cost"
    And every completed timesheet entry cost should equal duration times rate

  Scenario: Timesheet tabs are available
    Given I open the "Timesheets" page
    When I open the timesheet "Rates" tab
    Then the page should satisfy requirement "timesheet-rates"

  # Needs the expected commission/profit formula (the screenshots in the brief did not come through)
  @wip @commission
  Scenario: Commission and profit follow the technician's commission settings
    Given I open the "Timesheets" page
    Then the commission figures should match the technician's commission settings
