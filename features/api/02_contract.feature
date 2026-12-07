@api @regression @contract
Feature: GraphQL contract
  Detects backend contract drift (removed/renamed fields, enum changes) before UI tests fail.

  Background:
    Given I have an API session as "admin"

  Scenario: Business operations exist
    Then the GraphQL operations "createServiceArea, deleteServiceArea, inviteUser, updateUser, createClient, deleteClient, createJob, updateJob, deleteJob, listJobsByFranchisee, listClientsByFranchisee, getServiceAreasByFranchiseeId, getFranchiseeUsers, getMaskedNumberByFranchisee" should exist

  Scenario: Key types match the recorded contract
    Then the GraphQL contract should match the baseline

  Scenario Outline: <list> list returns well-formed records
    When I list "<list>" via the API
    Then every item should have the fields "<fields>"

    Examples:
      | list          | fields                                      |
      | service areas | serviceAreaId, name, timezone               |
      | clients       | clientId, firstName, phone                  |
      | jobs          | jobId, jobNumber, jobStatus                 |
      | job types     | jobTypeId, name, hours                      |
      | job sources   | jobSourceId, name                           |
      | team members  | userId, email, status                       |

  # Records holding null in fields the schema declares non-null break any client that selects them.
  # Open bug SCRUM-478 (1 Dec 2026): Client.tags, Coordinate.latitude and User.username come back null.
  Scenario Outline: <list> never return null for non-nullable fields
    Then reading "<list>" should not return null for non-nullable fields

    Examples:
      | list          |
      | service areas |
      | clients       |
      | jobs          |
      | team members  |
