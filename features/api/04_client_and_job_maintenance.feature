@api @regression @job
Feature: Clients and jobs can be edited, found and removed through the API
  Background:
    Given a service area exists for zip "90012"
    And a new subcontractor is assigned to the service area with job type "Locksmith" and daily capacity 5
    And a job exists for the test technician

  Scenario: Client name and company can be changed
    When I change the job's client name and company via the API
    Then reading the client should return the new name and company

  Scenario: Global search finds a new job and its client
    Then global search by the client's name should find the client and the job

  Scenario: A deleted job is no longer found
    When I delete the job via the API
    Then the job should no longer be found by ID or number

  Scenario: A deleted client is no longer found
    When I delete the job via the API
    And I delete the job's client via the API
    Then the client should no longer be found

  Scenario: A new job is counted as Submitted in the job status summary
    Given I record the job status summary
    When a job exists for the test technician
    Then the "Submitted" count in the job status summary should have grown
