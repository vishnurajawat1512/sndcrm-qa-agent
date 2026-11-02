@ui @regression @schedule
Feature: Schedule
  The schedule shows future scheduled jobs with their time window.

  Background:
    Given I am logged in as "admin"
    And a service area exists for zip "90012"
    And the test technician is assigned to the service area with job type "Locksmith" and daily capacity 5

  @flaky
  Scenario: A job scheduled for tomorrow appears on the schedule
    Given a job exists for the test technician
    And I open the "Schedule" page
    Then the job should appear on the schedule with its time window

  @integrity
  Scenario: Schedule page UI is intact
    Given I open the "Schedule" page
    Then the "Schedule" page UI should be intact
