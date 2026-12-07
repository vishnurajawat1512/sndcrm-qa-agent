@ui @regression
Feature: Client detail page
  Opening a client from the Clients list shows its contact details, its jobs and its payments.

  Background:
    Given I am logged in as "admin"
    And a service area exists for zip "90012"
    And a new subcontractor is assigned to the service area with job type "Locksmith" and daily capacity 5
    And a job exists for the test technician

  Scenario: Client page shows contact details and the client's job
    When I open the job's client from the Clients list
    Then the client page should show the client's phone and service address
    And the client page should list the job with status "SUBMITTED"
    And the client page should count 0 payments

  Scenario: A payment on the client's job is counted on the client page
    When I record a "cash" payment of 15 on the job
    And I open the job's client from the Clients list
    Then the client page should count 1 payment
