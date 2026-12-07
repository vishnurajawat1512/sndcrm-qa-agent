@ui @regression @service-area
Feature: Service Area module (SCRUM-438)
  Create is covered by 02_service_area.feature. This feature covers editing, the colour picker
  (SCRUM-296) and where the colour is used (SCRUM-297), delete, list search / sort / status /
  export, phone numbers per area and the area Book Job picks from the ZIP code.

  Background:
    Given I am logged in as "admin"
    And a service area exists for zip "90012"

  # ---------------------------------------------------------------- edit and colour
  Scenario: A service area can be renamed and recoloured, and the colour is saved (SCRUM-296)
    When I open the service area for editing
    And I rename it, choose the colour "Purple" and update it
    Then the service area should be saved with the new name and colour
    And reopening it should show the colour "Purple" selected

  Scenario: A service area can be deleted
    Then the service area should offer a delete action

  # ---------------------------------------------------------------- colour in other screens (SCRUM-297)
  Scenario: The service area colour shows on the schedule's job blocks
    Given the service area colour is "Purple"
    And technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    Then the job card on the schedule should use the service area colour

  Scenario: The service area colour shows on the dashboard
    Given the service area colour is "Purple"
    And technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    Then the dashboard should show the service area in its colour

  # ---------------------------------------------------------------- list
  Scenario: The service area list can be searched by name
    Given I open the "Service Areas" page
    When I search the service areas list for that service area
    Then the service area should be listed and enabled with zip "90012"

  Scenario Outline: The service area list can be sorted by <column>
    Then sorting the service areas by "<column>" should order the list ascending, then descending

    Examples:
      | column     |
      | Name       |
      | Created At |

  Scenario: The service area list can be filtered to disabled areas
    Given I open the "Service Areas" page
    When I search the service areas list for that service area
    And I disable the service area from the list
    Then filtering the service areas by status "Disabled" should list only "disabled" areas

  Scenario: The service area list can be exported
    Then exporting the service areas should download a CSV that includes the service area

  # ---------------------------------------------------------------- phone numbers
  Scenario: A phone number can be linked to a service area
    When I open the service area for editing
    And I assign the first purchased phone number to the service area and save the assignments
    Then the API should list that number for the service area
    And I unassign the number from the service area

  # ---------------------------------------------------------------- Book Job
  Scenario: Booking a job offers the service areas that cover the client's ZIP code
    Given I open the "Job Form" page
    When I enter a new client at an address in ZIP "90012" on the job form
    Then the job form should offer only the service areas that cover ZIP "90012", choosing it when there is one
