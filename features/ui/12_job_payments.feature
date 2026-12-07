@ui @regression @job
Feature: Job payments in the web app
  A payment taken on the job's Payments tab is saved, counted as paid and visible to the API;
  a payment recorded elsewhere shows up on the job.

  Background:
    Given I am logged in as "admin"
    And a service area exists for zip "90012"
    And a new subcontractor is assigned to the service area with job type "Locksmith" and daily capacity 5
    And a job exists for the test technician
    And I open the job

  Scenario: A cash payment taken on the Payments tab is saved and counted as paid
    When I open the job's "Payments" tab
    And I record a "Cash" payment of 25.5 from the Payments tab
    Then the Payments tab should list a payment of 25.5
    And the Payments tab should show 25.5 paid
    And the API should list a completed payment of 25.5 for the job

  Scenario: A payment recorded through the API appears on the job's Payments tab
    When I record a "check" payment of 40 on the job
    And I reload the job page
    And I open the job's "Payments" tab
    Then the Payments tab should list a payment of 40
    And the Payments tab should show 40 paid
