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
