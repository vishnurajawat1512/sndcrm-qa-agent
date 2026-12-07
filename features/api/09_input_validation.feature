@api @regression @validation
Feature: The API validates client, payment, job, service area and note input
  Clients must have a real first name, a valid email and a valid phone number; payments must be a
  positive amount in whole cents. Anything created is removed after the scenario.

  @negative
  Scenario Outline: A client with <case> is rejected
    When I try to create a client via the API with "<field>" set to "<value>"
    Then the client should be rejected

    Examples:
      | case                       | field     | value        |
      | an empty first name        | firstName | <empty>      |
      | a first name of spaces     | firstName | \s\s\s       |
      | an invalid email           | email     | not-an-email |
      | letters in the phone       | phone     | 20655abcde   |
      | a 5-digit phone            | phone     | 20655        |

  @negative
  Scenario Outline: A payment of <amount> is rejected
    Given a job exists for a new client via the API
    When I record a cash payment of <amount> on that job via the API
    Then the payment should be rejected with "Amount must be greater than 0"

    Examples:
      | amount |
      | -50    |
      | 0      |

  @negative
  Scenario: A payment is not stored with fractions of a cent
    Given a job exists for a new client via the API
    When I record a cash payment of 0.001 on that job via the API
    Then the payment should not be stored with fractions of a cent

  # ---------------------------------------------------------------- jobs, service areas, notes (added 1 Dec 2026)
  @negative
  Scenario: A job that ends before it starts is rejected
    When I try to create a job via the API that ends before it starts
    Then the job should be rejected

  @negative
  Scenario: A service area without a name is rejected
    When I try to create a service area via the API with an empty name
    Then the service area should be rejected

  @negative
  Scenario: An empty note is rejected
    Given a job exists for a new client via the API
    When I try to add an empty note to that job via the API
    Then the note should be rejected

  # Found 1 Dec 2026: numbers of deleted clients are handed out again.
  Scenario: A deleted client's number is not given to a new client
    When I create a client via the API, note its client number and delete the client
    And I create another client via the API
    Then the new client should not be given the deleted client's number
