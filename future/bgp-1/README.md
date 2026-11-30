# Naive BGP (Border Gateway Protocol)

- explain BGP, just another routing protocol
- hand-wave what an AS/ASN is (explain in next chapter)
- review a little about BIRD
- jump into the exercise: build it all out with naive BGP


In previous chapters, we explored a couple of different routing protocols that make the internet a little bit more feasible as it scales. We saw some of the problems with RIP and how they were improved with OSPF. But even OSPF has its own problems! Let's think about what those problems might be:

- *trust*. OSPF inherently trusts routes that are being passed around from other routers. This can be a problem if there's a bad actor on the internet. How do we know that these routes are correct? How do we know that traffic isn't being sent to an illegitimate server?

- *leaking information*. OSPF is a system that provides exact detail of every operator's network. Every single router that participates in that routing system is identified and all of its link information is shared. This can give away a lot of information that a large network operator would not rather not share with the rest of the world. For the same reason that a big corporation wouldn't necessarily want to publish maps of all of their offices, including where the chief financial officer goes and the boardroom location and everything else like that, publishing information about your detailed network maps could be a security problem.

- *scaling issues*. OSPF can practically scale at the very largest to a thousand, perhaps ten thousand routers. The internet is at least _millions_ of routers (but theoretically could be as many as a billion). As we saw in the OSPF chapter, routers communicate all route information they have. This can be a ridiculous amount of information. If we have millions of routers, they all need to have the correct information they need to make routing decisions.

- *routing control*. The shortest path isn't necessarily what the business entities on the internet want. OSPF inherently finds the fewest number of routers between clients and destination. But that doesn't take into consideration the relationships between various business entities. For example, Netflix might have connections to dozens of different network providers, but some of those connections are cheaper and faster than others and perhaps some of them are only used for high-traffic events. This is an example where making a routing decision for the "shortest path" might not be in the interests of the businesses involved. Businesses want to have control over how their bits traverse the internet.

## BGP, Explained

So now let's talk about the routing protocol that is *actually used* between networks on the internet. BGP or border gateway protocol is the protocol that's widely used across the internet that allows network operators to manage network connections and handle the kinds of problems we listed above.

We're going to start with the simplest possible configuration by taking the internet we were using in the previous chapter on RIP and OSPF and simply replacing the routing protocol for every single router with BGP. What we are going to create in this chapter is in no way what you would *actually* see on the internet, but it _will_ help us understand the concepts used in BGP before tackling more complex and realistic situations.

## Let's build a BGP network!

Just like with everything else we've done, it's software all the way down. Okay, we're gonna go down we've explored the software that we'll use for managing network connections in the previous chapter. Bird! Ready. Let's do a little review of Bird. Take a look at our [description of how BIRD works in the RIP chapter for a refresher](../../chapters/1.4-automatic-route-configuration/README.md#how-bird-works).

If you did our previous chapters, you saw that we hard-coded the IP address and routing information for each of our routers. We built out automatic route configuration using RIP in our previous chapter. Instead of converting from RIP to BGP, we're going to take a step back and start with those hard-coded IP routing configurations again.

Similar to our previous chapters, we're going to approach this one router at a time. Let's start by taking a look at our Comcast network. We have two routers in the Comcast network that we can convert to using BGP.

- bird is already installed on all routers without configuration files
- we are going to create `bird.conf` files for `router-c2` and `router-c3` and see them exchange routes for the networks they're directly connected to

Every router's starting `bird.conf` begins with a few lines that log everything BIRD does to `/var/log/bird.log`. Keep those lines at the top of each configuration you write: `byoi-visualize` replays your network from those logs (it needs [bun](https://bun.sh/) installed).

Drop this configuration into `router-c2`:

```

```

- 
 
<!-- WE LEFT OFF HERE!! -->

- do something to explain what an AS is (hand-wavy)
- throw some bird configs out there
- have students write out all the damn configs (or point them to final)
- experiment with killing routers in different ways (iptables and docker kill) and see convergence
- maybe some visualization?

- "how did we move from a state where there were a bunch of different routing protocols to BGP?"
- proposed pedagogy: static routes -> lots of BPG -> carve OSPF out of an AS -> keep going, starting at spurs go to transit at the end
- TODO: get rid of router z5 because it's dumb
- 

START HERE