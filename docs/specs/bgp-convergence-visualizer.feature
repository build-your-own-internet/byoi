Feature: BGP convergence visualizer
  Replays what BGP did in the bgp-1 lab from the routers' own BIRD logs. It
  shows the evidence and leaves the diagnosis to the student.

  Rule: Collecting leaves the evidence alone

    Scenario: Collecting writes nothing to the logs
      Given a running bgp-1 lab
      When the learner runs byoi-visualize
      Then no router's log gains a line because of the collection

  Rule: Missing prerequisites are explained

    Scenario: No lab is running
      Given no bgp-1 router container exists
      When the learner runs byoi-visualize
      Then the app opens with no replay
      And it says how to build the lab and start a new test

    Scenario: Another chapter's lab is running
      Given the running router containers were built from another chapter
      When the learner runs byoi-visualize in future/bgp-1
      Then the app opens with no replay, as if no lab were running

    Scenario: bun is not installed
      Given bun is not installed
      When the learner runs byoi-visualize in future/bgp-1
      Then it exits with a failure status
      And it prints the command that installs bun

  Rule: The log view starts with what matters

    Scenario: No router chosen
      Given the app is serving the z7 run
      When a learner opens the app
      Then the Log tab shows lines from all 21 routers

    Scenario: Bookkeeping is hidden at first
      Given the app is serving the z7 run
      When a learner opens the app
      Then the log view shows messages, session state changes, route changes and errors
      And it shows no "already in kernel" line

  Rule: Every router is accounted for

    Scenario: Logs come from running and killed routers
      Given the bgp-1 lab was built with "byoi-rebuild --final"
      And router-g4 was stopped with docker kill
      When the learner runs byoi-visualize
      Then the run holds a BIRD log for each of the 21 routers
      And the app shows router-g4 as stopped, with the time of its last log line

    Scenario: A router without a log is reported
      Given router-z8 has no BIRD log
      When the learner runs byoi-visualize
      Then the replay opens with the other 20 routers' logs
      And the app names router-z8 as having no log

    Scenario: Large logs
      Given the routers' logs total more than 50 MB
      When the learner runs byoi-visualize
      Then it warns about the size and still opens the replay

  Rule: A running replay can be refreshed

    Scenario: Pulling the latest logs
      Given byoi-visualize is serving a replay of a running lab
      When the learner presses "Pull latest logs"
      Then the replay includes lines written since the previous pull

    Scenario: A failed pull keeps the current replay
      Given byoi-visualize is serving a replay
      And Docker can't be reached
      When the learner presses "Pull latest logs"
      Then the app says the pull failed and why
      And the current replay stays usable

    Scenario: The lab starts after the app
      Given the app is open with no replay
      And the bgp-1 lab has since been built
      When the learner presses "Pull latest logs"
      Then the replay opens

  Rule: The lab logs without any recording step

    Scenario: The exercise lab logs from the start
      Given the bgp-1 lab was built with "byoi-rebuild"
      When router-c2 starts with the config the exercise ships
      Then router-c2 writes every BIRD message to its BIRD log

    Scenario: Recording isn't needed in bgp-1
      When the learner runs "byoi-rebuild --final --record-data" in future/bgp-1
      Then the lab is built
      And byoi-rebuild says recording isn't needed because the logs are the recording
