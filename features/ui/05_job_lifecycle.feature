@ui @regression @job
Feature: Job lifecycle
  Create a job for a new or existing client, review it, and move it through every status
  until it is done – at which point it leaves the Jobs section and shows up in reports.

  Background:
    Given I am logged in as "admin"
    And a service area exists for zip "90012"
    And the test technician is assigned to the service area with job type "Locksmith" and daily capacity 5

  @smoke
  Scenario: Create a job for a new client and review it
    Given I open the "Job Form" page
    When I enter a new client with a unique mobile number on the job form
    And I choose job type "Locksmith" and the first job source
    And I enter a job description
    Then the default job window should be 2 hours
    When I schedule the job for tomorrow at 10:00 AM
    Then the default job window should be 2 hours
    When I choose the new service area and assign the test technician
    And I create the job
    Then a unique job number should be displayed
    And the job review should show the client, schedule, service area and technician
    And no backend errors should have occurred

  Scenario: Search an existing client from the job form
    Given a client already exists with a known mobile number
    And I open the "Job Form" page
    When I search and select the existing client on the job form
    Then the client details on the job form should be pre-filled

  Scenario: Move a job through every status until it is done
    Given a job exists for the test technician
    When I open the job
    And I update the job status through "In Progress, Pending, Done Pending Approval, Done"
    Then the job should no longer be listed in the active jobs
    And the job should be available in reports

  Scenario: Find a job by its number in the Jobs list
    Given a job exists for the test technician
    And I open the "Jobs" page
    When I search the jobs list for that job number
    Then the job should be listed

  @negative
  Scenario: A job cannot be created without details
    Given I open the "Job Form" page
    When I submit the job form without any details
    Then the job should not be created

  @integrity
  Scenario: Job form UI is intact
    Given I open the "Job Form" page
    Then the "Job Form" page UI should be intact
    And the page should satisfy requirement "job-form"
