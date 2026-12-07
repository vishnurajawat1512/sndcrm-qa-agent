@api @regression @scheduling
Feature: Job Scheduling and Dispatch module – API
  Booking against technician capacity (SCRUM-287), assigning and reassigning, rescheduling, status
  changes with their dashboard signals (SCRUM-300), and Jobs list filters and sorting. Technicians
  and jobs are created for each scenario and removed afterwards.

  Background:
    Given a service area exists for zip "90012"

  # ---------------------------------------------------------------- capacity (SCRUM-287)
  Scenario: The capacity forecast counts the jobs booked for each day
    Given technician "Tech 1" can take 3 jobs a day in the service area
    And technician "Tech 1" has 2 jobs booked 1 day from now
    Then technician "Tech 1" should have used 2 of 3 jobs 1 day from now
    And technician "Tech 1" should have used 0 of 3 jobs 2 days from now

  Scenario: Booking a technician past their daily limit is refused without an override
    Given technician "Tech 1" can take 1 job a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    When I book another job for technician "Tech 1" 1 day from now
    Then the booking should be refused because the daily limit is full
    And technician "Tech 1" should have used 1 of 1 job 1 day from now

  Scenario: An override books a technician past their daily limit
    Given technician "Tech 1" can take 1 job a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    When I book another job for technician "Tech 1" 1 day from now with a capacity override
    Then the booking should succeed
    And technician "Tech 1" should have used 2 of 1 jobs 1 day from now

  Scenario: A full day does not limit bookings on other days
    Given technician "Tech 1" can take 1 job a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    When I book a job for technician "Tech 1" 2 days from now
    Then the booking should succeed

  # ---------------------------------------------------------------- assign and reassign
  Scenario: A job can be reassigned to a technician with room that day
    Given technician "Tech 1" can take 2 jobs a day in the service area
    And technician "Tech 2" can take 2 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    When I reassign the job to technician "Tech 2" via the API
    Then the job should be assigned to technician "Tech 2"
    And technician "Tech 1" should have used 0 of 2 jobs 1 day from now
    And technician "Tech 2" should have used 1 of 2 jobs 1 day from now

  Scenario: Reassigning a job to a technician whose day is full is refused
    Given technician "Tech 2" can take 1 job a day in the service area
    And technician "Tech 2" has 1 job booked 1 day from now
    And technician "Tech 1" can take 2 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    When I reassign the job to technician "Tech 2" via the API
    Then the reassignment should be refused because the daily limit is full
    And the job should be assigned to technician "Tech 1"

  # ---------------------------------------------------------------- reschedule
  Scenario: Rescheduling moves the job on the technician's calendar and capacity
    Given technician "Tech 1" can take 2 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    When I move the job to 3 days from now at 14:00 via the API
    Then the calendar of technician "Tech 1" should show the job 3 days from now at 14:00
    And technician "Tech 1" should have used 0 of 2 jobs 1 day from now
    And technician "Tech 1" should have used 1 of 2 jobs 3 days from now

  # ---------------------------------------------------------------- status changes and dashboard signals (SCRUM-300)
  Scenario: Open → In Progress → Done updates the job counts and the change marker
    Given technician "Tech 1" can take 2 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    Then moving the job through "In Progress, Done" should update the job counts and the change marker each time

  Scenario: Open → Cancelled updates the job counts and the change marker
    Given technician "Tech 1" can take 2 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    Then moving the job through "Cancelled" should update the job counts and the change marker each time

  # ---------------------------------------------------------------- jobs list filters and sorting
  Scenario: Jobs can be listed for one technician
    Given technician "Tech 1" can take 2 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    Then listing jobs for technician "Tech 1" should return only that technician's jobs, including the new one

  Scenario: Jobs can be listed for a scheduled date range
    Given technician "Tech 1" can take 2 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 2 days from now
    Then listing jobs scheduled 2 days from now should include the job and only jobs scheduled that day

  Scenario: Jobs can be listed by technician and status together
    Given technician "Tech 1" can take 2 jobs a day in the service area
    And technician "Tech 1" has 1 job booked 1 day from now
    Then listing "Submitted" jobs for technician "Tech 1" should return only that technician's jobs in that status

  Scenario Outline: Jobs can be sorted by <field> <direction>
    Then listing jobs sorted by "<field>" <direction> should return them in that order

    Examples:
      | field     | direction |
      | jobNumber | desc      |
      | jobNumber | asc       |
      | createdAt | asc       |
      | createdAt | desc      |
