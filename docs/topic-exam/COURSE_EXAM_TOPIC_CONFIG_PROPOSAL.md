# Course-exam topic configuration - PROPOSAL (not applied)

Generated read-only (SELECT only) from the `studyguard` database by `scripts/proposeCourseExamTopics.cjs`. **Nothing was written.** The v2 tables do not exist in `studyguard` yet (confirmed), so this cannot be applied there until the migrations are approved.

## Rule used
A course's exam covers **every topic of the course** (the syllabus-aligned topic list), because the agreed rule is "eligible across every eligible topic". Every topic below already has an Easy, Medium and Hard assessment pool (>= 10 usable questions per level), so the Easy >= 80 / Medium >= 85 / Hard-submitted rule can be satisfied for each.

## How to apply later (after migrations + Developer role are approved)
For each course, as a Developer: Developer tools -> Course exam configuration -> select topics -> Save (or `PUT /api/dev/course-exams/<CODE>/topics` with `{"topicIds":[...]}`). The exam stays **disabled** until a Developer enables it, and cannot start until enough VERIFIED + PUBLISHED questions exist (fails closed). Rollback: save an empty topic list (exam locks with NO_TOPICS_CONFIGURED) or disable it.

### CA (10 topics)
| Topic | Topic id | Easy | Medium | Hard |
|---|---|---|---|---|
| Cache Memory | `cmuwsin1m00n1tcdycokxg8r7` | 10 | 10 | 10 |
| Computer Organization Fundamentals | `cmuwsin1g00mptcdy45tkb3ba` | 10 | 10 | 10 |
| CPU Organization | `cmuwsin1k00mvtcdyk4tx0fro` | 10 | 10 | 10 |
| Digital Logic and Boolean Concepts | `cmuwsin1i00mttcdy0ovtymya` | 10 | 10 | 10 |
| I/O Organization | `cmuwsin1n00n3tcdydcykoxow` | 10 | 10 | 10 |
| Instruction Set Architecture | `cmuwsin1l00mxtcdyof9yz8kh` | 10 | 10 | 10 |
| Memory Hierarchy | `cmuwsin1m00mztcdy4xgqzvwv` | 10 | 10 | 10 |
| Number Systems and Data Representation | `cmuwsin1h00mrtcdyfil8i6js` | 10 | 10 | 10 |
| Performance and Parallelism | `cmuwsin1p00n7tcdy0nygvae4` | 10 | 10 | 10 |
| Pipelining | `cmuwsin1o00n5tcdyte1rox4r` | 10 | 10 | 10 |

`topicIds`: `["cmuwsin1m00n1tcdycokxg8r7","cmuwsin1g00mptcdy45tkb3ba","cmuwsin1k00mvtcdyk4tx0fro","cmuwsin1i00mttcdy0ovtymya","cmuwsin1n00n3tcdydcykoxow","cmuwsin1l00mxtcdyof9yz8kh","cmuwsin1m00mztcdy4xgqzvwv","cmuwsin1h00mrtcdyfil8i6js","cmuwsin1p00n7tcdy0nygvae4","cmuwsin1o00n5tcdyte1rox4r"]`

### DBMS (10 topics)
| Topic | Topic id | Easy | Medium | Hard |
|---|---|---|---|---|
| Concurrency Control | `cmuwsinfs01catcdyg29skoud` | 10 | 10 | 10 |
| Database Fundamentals | `cmuwsinfn01butcdyl11zo2ol` | 10 | 10 | 10 |
| ER Model | `cmuwsinfn01bwtcdyl0wpgin4` | 10 | 10 | 10 |
| Functional Dependencies | `cmuwsinfr01c4tcdyvyg2mgay` | 10 | 10 | 10 |
| Indexing | `cmuwsinft01cctcdygpwb3pcd` | 10 | 10 | 10 |
| Normalization | `cmuwsinfr01c6tcdyoly421ox` | 10 | 10 | 10 |
| Relational Algebra | `cmuwsinfq01c2tcdypcbauaqs` | 10 | 10 | 10 |
| Relational Model | `cmuwsinfo01bytcdywqo52u89` | 10 | 10 | 10 |
| SQL | `cmuwsinfp01c0tcdy3wmoyo1w` | 10 | 10 | 10 |
| Transactions | `cmuwsinfs01c8tcdyz1dhlje5` | 10 | 10 | 10 |

`topicIds`: `["cmuwsinfs01catcdyg29skoud","cmuwsinfn01butcdyl11zo2ol","cmuwsinfn01bwtcdyl0wpgin4","cmuwsinfr01c4tcdyvyg2mgay","cmuwsinft01cctcdygpwb3pcd","cmuwsinfr01c6tcdyoly421ox","cmuwsinfq01c2tcdypcbauaqs","cmuwsinfo01bytcdywqo52u89","cmuwsinfp01c0tcdy3wmoyo1w","cmuwsinfs01c8tcdyz1dhlje5"]`

### DSA (8 topics)
| Topic | Topic id | Easy | Medium | Hard |
|---|---|---|---|---|
| Arrays | `cmubatxm2000412f3vj9gr0zy` | 10 | 10 | 10 |
| Graphs | `cmubatxmh000g12f39ryascus` | 10 | 10 | 10 |
| Hashing | `cmubatxmi000i12f3e9qfvaht` | 10 | 10 | 10 |
| Linked Lists | `cmubatxmd000612f3jhlbt1p2` | 10 | 10 | 10 |
| Queues | `cmubatxmf000a12f3r852xknb` | 10 | 10 | 10 |
| Recursion | `cmubatxmf000c12f3otw2uy8p` | 10 | 10 | 10 |
| Stacks | `cmubatxme000812f3tdzllf8r` | 10 | 10 | 10 |
| Trees | `cmubatxmg000e12f3e267zsqt` | 10 | 10 | 10 |

`topicIds`: `["cmubatxm2000412f3vj9gr0zy","cmubatxmh000g12f39ryascus","cmubatxmi000i12f3e9qfvaht","cmubatxmd000612f3jhlbt1p2","cmubatxmf000a12f3r852xknb","cmubatxmf000c12f3otw2uy8p","cmubatxme000812f3tdzllf8r","cmubatxmg000e12f3e267zsqt"]`

### OOP (10 topics)
| Topic | Topic id | Easy | Medium | Hard |
|---|---|---|---|---|
| Abstract Classes | `cmubatxmm000u12f3qyx37b1r` | 10 | 10 | 10 |
| Access Modifiers | `cmubatxmj000m12f3jnkucrc8` | 10 | 10 | 10 |
| Constructors | `cmubatxmo000y12f3hc7g49i7` | 10 | 10 | 10 |
| Encapsulation | `cmubatxmi000k12f312o6tao7` | 10 | 10 | 10 |
| Exception Handling | `cmubatxmq001212f3na5g76b0` | 10 | 10 | 10 |
| Inheritance | `cmubatxmk000o12f306dt95dx` | 10 | 10 | 10 |
| Interfaces | `cmubatxmn000w12f3iycmbsjz` | 10 | 10 | 10 |
| Overloading | `cmubatxml000s12f3zkd9bw94` | 10 | 10 | 10 |
| Polymorphism | `cmubatxmk000q12f312xln26s` | 10 | 10 | 10 |
| Static Members | `cmubatxmp001012f3stb4j16d` | 10 | 10 | 10 |

`topicIds`: `["cmubatxmm000u12f3qyx37b1r","cmubatxmj000m12f3jnkucrc8","cmubatxmo000y12f3hc7g49i7","cmubatxmi000k12f312o6tao7","cmubatxmq001212f3na5g76b0","cmubatxmk000o12f306dt95dx","cmubatxmn000w12f3iycmbsjz","cmubatxml000s12f3zkd9bw94","cmubatxmk000q12f312xln26s","cmubatxmp001012f3stb4j16d"]`

### OS (9 topics)
| Topic | Topic id | Easy | Medium | Hard |
|---|---|---|---|---|
| CPU Scheduling | `cmuwsimnt0008tcdyotnqvga3` | 10 | 10 | 10 |
| Deadlocks | `cmuwsimnw000ctcdy8c7fch7q` | 10 | 10 | 10 |
| File Systems | `cmuwsimo0000itcdy93rmv0xv` | 10 | 10 | 10 |
| Memory Management | `cmuwsimny000etcdykh6rvgx0` | 10 | 10 | 10 |
| OS Fundamentals | `cmuwsimn70002tcdyq5xlvp4z` | 10 | 10 | 10 |
| Processes | `cmuwsimnq0004tcdyf5h3om5a` | 10 | 10 | 10 |
| Synchronization | `cmuwsimnv000atcdypbvp5w41` | 10 | 10 | 10 |
| Threads | `cmuwsimns0006tcdy2o1zklb8` | 10 | 10 | 10 |
| Virtual Memory | `cmuwsimo0000gtcdyrd646rzt` | 10 | 10 | 10 |

`topicIds`: `["cmuwsimnt0008tcdyotnqvga3","cmuwsimnw000ctcdy8c7fch7q","cmuwsimo0000itcdy93rmv0xv","cmuwsimny000etcdykh6rvgx0","cmuwsimn70002tcdyq5xlvp4z","cmuwsimnq0004tcdyf5h3om5a","cmuwsimnv000atcdypbvp5w41","cmuwsimns0006tcdy2o1zklb8","cmuwsimo0000gtcdyrd646rzt"]`

### SPL (10 topics)
| Topic | Topic id | Easy | Medium | Hard |
|---|---|---|---|---|
| Arrays & Pointers | `cmubatxmt001a12f3fiepuugp` | 10 | 10 | 10 |
| Call Stack | `cmubatxmy001m12f3au33vjng` | 10 | 10 | 10 |
| Data Types | `cmubatxmq001412f3d8jo2m5c` | 10 | 10 | 10 |
| Deallocation | `cmubatxmv001e12f3g6xl6xq8` | 10 | 10 | 10 |
| Dereferencing | `cmubatxmt001812f3lv2ma5gn` | 10 | 10 | 10 |
| Dynamic Memory | `cmubatxmu001c12f38rj5i8u5` | 10 | 10 | 10 |
| Pointers | `cmubatxms001612f3duuatvk5` | 10 | 10 | 10 |
| Storage Classes | `cmubatxmx001k12f3b4t9wv79` | 10 | 10 | 10 |
| Strings | `cmubatxmv001g12f33tbvirum` | 10 | 10 | 10 |
| Structures | `cmubatxmw001i12f31769fd68` | 10 | 10 | 10 |

`topicIds`: `["cmubatxmt001a12f3fiepuugp","cmubatxmy001m12f3au33vjng","cmubatxmq001412f3d8jo2m5c","cmubatxmv001e12f3g6xl6xq8","cmubatxmt001812f3lv2ma5gn","cmubatxmu001c12f38rj5i8u5","cmubatxms001612f3duuatvk5","cmubatxmx001k12f3b4t9wv79","cmubatxmv001g12f33tbvirum","cmubatxmw001i12f31769fd68"]`

