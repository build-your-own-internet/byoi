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

Just like with everything else we've done, it's software all the way down. Okay, we're gonna go down we've explored the software that we'll use for managing network connections in the previous chapter. BIRD! Let's do a little review of BIRD. Take a look at our [description of how BIRD works in the RIP chapter for a refresher](../../chapters/1.4-automatic-route-configuration/README.md#how-bird-works).

Similar to our previous chapters, we're going to approach this one router at a time. Let's start by taking a look at our Comcast network. We have two routers in the Comcast network that we can convert to using BGP.

BIRD is already installed on all routers in our toy internet, but it doesn't have any routing configuration yet. we are going to append a BGP configuration to the `bird.conf` files for `router-c2` and `router-c3` and see them exchange routes for the networks they're directly connected to.

First, `hopon router-c2` and paste the following text when you see the prompt:

```
cat << EOF >> /etc/bird/bird.conf

# BGP peering with AS103 (Comcast)
protocol bgp bgp_c3 {
  local 1.2.0.2 as 102;
  neighbor 1.2.0.3 as 103;

  ipv4 {
    import all;
    export all;
  };
}

EOF
```

This will set the configuration for our router so that it wants to run the BGP protocol and connect to `router-c3`. There are a few things happening in here, but we don't want to go into more depth until we have more context. The important thing to call out is this is the `local` and the `neighbor` designations. What these two lines are saying is, "I, router-c2, am at IP address 1.2.0.2 and I am forming a BGP session with my neighbor at IP address 1.2.0.3."

Once you've completed that step, run `restartify bird` on `router-c2`. That will validate that your configuration works and then it will inform the running `bird` process that it should load your new configuration.

The routers are also going to have to keep track of what are called "AS numbers". In this example, `router-c2` is going to use the `102` number, and `router-c3` is going to use the `103` number. These numbers don't mean anything right now; BGP needs each router to have one of these numbers and we will explain why in the next chapter. For now, all you need to do is give each router a unique AS number.

You could come up with your own system for assigning numbers to routers, but we think it's easier if you follow our recommended numbering system. For each row in this table, you'll need to make a `protocol bgp <id>` entry in the router's `bird.conf` file. The first row is the example that we just provided.

| Router | `local` AS | `local` IP | `neighbor` IP | `neighbor` AS |
| ------ | ---------- | ---------- | ------------- | ------------- |
| c2     | 102        | 1.2.0.2    | 1.2.0.3       | 103           |
| c3     | 103        | 1.2.0.3    | 1.2.0.2       | 102           |
| c3     | 103        | 2.1.0.3    | 2.1.0.6       | 206           |
| z5     | 205        | 2.5.6.5    | 2.5.6.6       | 206           |
| z5     | 205        | 2.5.7.5    | 2.5.7.7       | 207           |
| z5     | 205        | 2.5.8.5    | 2.5.8.8       | 208           |
| z6     | 206        | 2.1.0.6    | 2.1.0.3       | 103           |
| z6     | 206        | 2.5.6.6    | 2.5.6.5       | 205           |
| z6     | 206        | 2.6.7.6    | 2.6.7.7       | 207           |
| z6     | 206        | 2.6.8.6    | 2.6.8.8       | 208           |
| z7     | 207        | 2.4.0.7    | 2.4.0.4       | 404           |
| z7     | 207        | 2.4.0.7    | 2.4.0.2       | 10102         |
| z7     | 207        | 2.3.0.7    | 2.3.0.5       | 305           |
| z7     | 207        | 2.3.0.7    | 2.3.0.6       | 306           |
| z7     | 207        | 2.5.7.7    | 2.5.7.5       | 205           |
| z7     | 207        | 2.6.7.7    | 2.6.7.6       | 206           |
| z7     | 207        | 2.7.8.7    | 2.7.8.8       | 208           |
| z8     | 208        | 2.8.0.8    | 2.8.0.3       | 803           |
| z8     | 208        | 2.8.0.8    | 2.8.0.2       | 10002         |
| z8     | 208        | 2.8.0.8    | 2.8.0.4       | 10204         |
| z8     | 208        | 2.5.8.8    | 2.5.8.5       | 205           |
| z8     | 208        | 2.6.8.8    | 2.6.8.6       | 206           |
| z8     | 208        | 2.7.8.8    | 2.7.8.7       | 207           |
| t5     | 305        | 3.5.6.5    | 3.5.6.6       | 306           |
| t5     | 305        | 3.5.7.5    | 3.5.7.7       | 307           |
| t5     | 305        | 3.5.8.5    | 3.5.8.8       | 308           |
| t5     | 305        | 2.3.0.5    | 2.3.0.7       | 207           |
| t6     | 306        | 3.5.6.6    | 3.5.6.5       | 305           |
| t6     | 306        | 3.6.7.6    | 3.6.7.7       | 307           |
| t6     | 306        | 3.6.8.6    | 3.6.8.8       | 308           |
| t6     | 306        | 2.3.0.6    | 2.3.0.7       | 207           |
| t7     | 307        | 3.4.0.7    | 3.4.0.3       | 403           |
| t7     | 307        | 3.4.0.7    | 3.4.0.2       | 10102         |
| t7     | 307        | 3.5.7.7    | 3.5.7.5       | 305           |
| t7     | 307        | 3.6.7.7    | 3.6.7.6       | 306           |
| t7     | 307        | 3.7.8.7    | 3.7.8.8       | 308           |
| t8     | 308        | 3.8.0.8    | 3.8.0.4       | 804           |
| t8     | 308        | 3.8.0.8    | 3.8.0.2       | 10002         |
| t8     | 308        | 3.9.0.8    | 3.9.0.2       | 902           |
| t8     | 308        | 3.5.8.8    | 3.5.8.5       | 305           |
| t8     | 308        | 3.6.8.8    | 3.6.8.6       | 306           |
| t8     | 308        | 3.7.8.8    | 3.7.8.7       | 307           |
| a2     | 402        | 4.1.0.2    | 4.1.0.3       | 403           |
| a2     | 402        | 4.1.0.2    | 4.1.0.4       | 404           |
| a3     | 403        | 4.1.0.3    | 4.1.0.2       | 402           |
| a3     | 403        | 4.1.0.3    | 4.1.0.4       | 404           |
| a3     | 403        | 3.4.0.3    | 3.4.0.2       | 10102         |
| a3     | 403        | 3.4.0.3    | 3.4.0.7       | 307           |
| a4     | 404        | 4.1.0.4    | 4.1.0.2       | 402           |
| a4     | 404        | 4.1.0.4    | 4.1.0.3       | 403           |
| a4     | 404        | 2.4.0.4    | 2.4.0.2       | 10102         |
| a4     | 404        | 2.4.0.4    | 2.4.0.7       | 207           |
| g2     | 802        | 8.2.0.2    | 8.2.0.3       | 803           |
| g2     | 802        | 8.1.0.2    | 8.1.0.4       | 804           |
| g3     | 803        | 8.2.0.3    | 8.2.0.2       | 802           |
| g3     | 803        | 2.8.0.3    | 2.8.0.2       | 10002         |
| g3     | 803        | 2.8.0.3    | 2.8.0.4       | 10204         |
| g3     | 803        | 2.8.0.3    | 2.8.0.8       | 208           |
| g4     | 804        | 8.1.0.4    | 8.1.0.2       | 802           |
| g4     | 804        | 3.8.0.4    | 3.8.0.2       | 10002         |
| g4     | 804        | 3.8.0.4    | 3.8.0.8       | 308           |
| s2     | 902        | 9.2.0.2    | 9.2.0.3       | 903           |
| s2     | 902        | 3.9.0.2    | 3.9.0.8       | 308           |
| s3     | 903        | 9.2.0.3    | 9.2.0.2       | 902           |
| i2     | 10002      | 2.8.0.2    | 2.8.0.3       | 803           |
| i2     | 10002      | 3.8.0.2    | 3.8.0.4       | 804           |
| i2     | 10002      | 3.8.0.2    | 3.8.0.8       | 308           |
| i2     | 10002      | 2.8.0.2    | 2.8.0.4       | 10204         |
| i2     | 10002      | 2.8.0.2    | 2.8.0.8       | 208           |
| n2     | 10102      | 3.4.0.2    | 3.4.0.3       | 403           |
| n2     | 10102      | 2.4.0.2    | 2.4.0.4       | 404           |
| n2     | 10102      | 3.4.0.2    | 3.4.0.7       | 307           |
| n2     | 10102      | 2.4.0.2    | 2.4.0.7       | 207           |
| v4     | 10204      | 2.8.0.4    | 2.8.0.3       | 803           |
| v4     | 10204      | 2.8.0.4    | 2.8.0.2       | 10002         |
| v4     | 10204      | 2.8.0.4    | 2.8.0.8       | 208           |

So since we're going to configure `router-c3` next, we would be referring to these two lines in the table:

| c3     | 103        | 1.2.0.3    | 1.2.0.2       | 102           |
| c3     | 103        | 2.1.0.3    | 2.1.0.6       | 206           |

and the bgp configuration for the router would be:

```text
# BGP peering with AS102 (Comcast)
protocol bgp bgp_c2 {
  local 1.2.0.3 as 103;
  neighbor 1.2.0.2 as 102;

  ipv4 {
    import all;
    export all;
  };
}
# BGP peering with AS206 (zayo)
protocol bgp bgp_z6 {
  local 2.1.0.3 as 103;
  neighbor 2.1.0.6 as 206;

  ipv4 {
    import all;
    export all;
  };
}
 
```

hopon `router-c3` and append those lines to the `bird.conf` file and then run `restartify bird` again on this router.

<!-- NOW WE WANT THE STUDENT TO WATCH THE BGP ACTION TAKING PLACE BEFORE THEIR EYES!!! -->


Every router's starting `bird.conf` begins with a few lines that log everything BIRD does to `/var/log/bird.log`. Keep those lines at the top of each configuration you write: `byoi-visualize` replays your network from those logs (it needs [bun](https://bun.sh/) installed).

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
