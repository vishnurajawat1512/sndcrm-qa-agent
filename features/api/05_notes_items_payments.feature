@api @regression @job
Feature: Notes, Price Book items and payments on a job
  Background:
    Given a service area exists for zip "90012"
    And a new subcontractor is assigned to the service area with job type "Locksmith" and daily capacity 5
    And a job exists for the test technician

  Scenario: A note can be added to a job, edited and deleted
    When I add the note "QA-AUTO first visit" to the job
    Then the job's notes should include it
    When I change the note to "QA-AUTO first visit (edited)"
    Then the job's notes should include it
    When I delete the note
    Then the job's notes should not include it

  Scenario: addJobNote adds a note to the job
    When I add the note "QA-AUTO quick note" to the job with addJobNote
    Then the job's notes should include it

  Scenario: A Price Book item can be added to a job and removed
    When I add 2 of the first Price Book item to the job
    Then the job's items should list it with that quantity and the Price Book price
    When I remove that item from the job
    Then the job should have no items
    And adding the item should have returned the new job item without errors

  Scenario Outline: A <type> payment can be recorded, corrected and deleted
    When I record a "<type>" payment of <amount> on the job
    Then the job's payments should list it as "completed" for <amount>
    And the job's payment stats should total <amount> in 1 payment
    When I change the payment amount to <corrected>
    Then the job's payments should list it as "completed" for <corrected>
    When I delete the payment
    Then the job should have no payments

    Examples:
      | type        | amount | corrected |
      | cash        | 25.5   | 30        |
      | check       | 100    | 80.25     |
      | credit_card | 49.99  | 50        |
