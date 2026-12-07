@api @regression @entities
Feature: Service area, client and job lifecycle via API

  Background:
    Given I have an API session as "admin"
    And I create a service area via the API

  Scenario: Service area is created with the Los Angeles timezone
    Then the service area should be returned by name with timezone "America/Los_Angeles"

  # Open bug SCRUM-477 (1 Dec 2026): a duplicate mobile number is accepted.
  Scenario: Client mobile number must be unique
    When I create a client via the API with a unique mobile number
    And I create another client via the API with the same mobile number
    Then the API should reject the request

  @negative
  Scenario: Client mobile number is mandatory
    When I create a client via the API without a mobile number
    Then the API should reject the request

  Scenario: Job is created and moved through every status
    When I create a client via the API with a unique mobile number
    And I create a job via the API for that client
    Then the job should have a unique job number and status "Submitted"
    When I move the job via the API through "In Progress, Pending, Done Pending Approval, Done"
    Then the job should be listed under status "Done"
