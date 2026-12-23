## Safety first {#safety}

> **The E-STOP on the screen does not replace the real button.** In danger always press the red button on the machine. It must cut off the motors and the plasma source by itself, even when the screen does not react.

Before every cut check that:

- nobody is within reach of the machine and nothing lies on the sheet,
- the ground clamp holds on the sheet or the grate,
- the air and the plasma source are on and the current of the source matches the material,
- the extraction runs or there is water in the table,
- you wear a face shield, gloves and sturdy clothes and a fire extinguisher is at hand.

Do not leave the machine while it cuts. Reach into the work area only when the machine stands still and the torch is off. Switch the plasma source off with its main switch before you change the nozzle or the electrode.

## The screen {#screen}

![The Operation tab](run)

The bar at the top is always visible:

- **State of the machine:** READY, RUNNING, PAUSED, HOMING NEEDED, ALARM or E-STOP.
- **Coordinates and material** the machine works with now.
- **Log in:** who is logged in.
- **:power::** shut down or restart the system.
- **?:** this manual, it opens at the screen you are on. In a narrower window it is in the menu with three lines.
- **E-STOP:** emergency stop from the screen. It reacts to the first touch, without a PIN and without a question.

The tabs are at the bottom. On a phone and in a narrower window they are under the button with three lines.

A coloured strip appears below the bar when the machine needs something, for example homing, or when the connection is lost.

## Switching on and off {#power}

1. Turn the main switch on and wait until {studio} appears on the screen.
2. Release the E-STOP button if it is pressed.
3. If the strip says **Machine is not homed**, clear the way and tap **Home (G28)**. The machine moves to its limit switches and finds its zero.

To switch off tap **:power:** and choose **Shut down**. Turn the main switch off only after the screen says that the system is off. The system cannot be shut down while a program runs or the machine moves.

## Login {#login}

Without a login you only watch the machine. **E-STOP, STOP and PAUSE always work, also without a login.**

Everything that moves the machine or fires the torch needs a login with a PIN: start, resume, jog, homing, zeroing, touch off and probing.

- **Operator** runs the machine, starts programs, chooses the material and prepares parts.
- **Admin** also changes materials and settings, deletes files, sees prices and starts updates.

Tap **Log in** and enter the PIN. Nothing starts by itself after the login, start the action with a new tap. After five wrong PINs you have to wait 30 seconds.

The login lasts until you log out and never expires during a cut. After work log out by tapping your name or the user icon. A logout does not stop a running program.

## Operation {#run}

![The Operation tab](run)

**Position.** The large number is the position from the zero of the sheet, the small one is the position of the machine. Tap the number to enter a value:

- **Move to:** the machine moves there.
- **Set position:** the machine stands still, only the zero moves.

**Zero** next to an axis sets the zero exactly where the machine stands. **Zero all** does it for all axes. **Go to X0 Y0** moves the machine above the zero of the sheet at the current height, so check first that the torch hits nothing.

**Touch off** lowers the torch slowly until it touches the sheet and sets Z0 there.

**Jog.** Choose a step of 0.1, 1 or 10 mm and tap a direction. With **Continuous** the machine moves while you hold the button. **Fast** switches to a higher speed.

**Feed override** makes the cut faster or slower while it runs. 100 % is the speed of the program. **Rapids** limits the moves without cutting, use 25 % for the first try of a program.

**START, PAUSE, STOP.** After a pause the machine stops smoothly and the torch goes off, START continues. **STOP** first stops the machine and switches the torch off, then it asks: **End** or **Continue the cut**.

**The Plasma card** shows whether the torch is on, whether the Arc OK signal came and which phase the cut is in. An error is one line above the preview. Tap it for the details, close it with the cross.

## Cutting step by step {#cut}

1. Put the sheet on the table and connect the ground clamp.
2. Home the machine if it asks for it.
3. In the **Materials** tab choose the material and the thickness and tap **Use for cutting**. Set the same current on the source.
4. In the **Files** tab choose the program and tap **Load for operation**.
5. Jog above the lower left corner of the sheet and set **Zero** for X and Y.
6. Use **Touch off** so that the height is right.
7. Look at the preview: all parts must lie on the sheet.
8. Check the surroundings, put the face shield on and tap **START**. The program does not start until you choose a material or confirm the values set in the torch. If it asks for a job number, enter it or tap **Skip**.

With the pierce cycle on, the machine finds the surface of the sheet for every part, ignites, pierces and goes down to the cut height. It moves sideways only after the Arc OK signal and the pierce time.

When the head does not find the sheet, the torch stays off, Z is lifted and the program ends with an error.

Watch the first parts with a hand at the E-STOP button.

## The arc: Arc OK and a lost arc {#arc}

**Arc OK** is the signal of the source that the arc really burns. The machine moves only after it.

- **The torch did not ignite.** The machine tries again. If that fails, the program is paused. Check the source, the air, the ground clamp and the nozzle. Then **START** tries again, **STOP** ends the program.
- **The arc went out during the cut.** The machine stops, the torch is lifted and the program is paused. **START** ignites again and continues where the cut was interrupted.

If the arc goes out often, look for these causes: a worn nozzle or electrode, a bad ground, too little air, a feed that is too fast or a warped sheet.

## Resume after an interruption {#resume}

When a program ends early, **The program was interrupted** appears above the preview with the button **Resume…**. This is so after STOP, E-STOP, a lost arc and a power failure.

1. Tap **Resume…** and choose where to continue:
   **From the interruption point**, **Back along the path** (goes back a few millimetres, the cut joins better) or **From a line / part**.
2. Tap **Prepare the continuation**. The preview shows the point of the interruption and the point of the start.
3. Check that the sheet has not moved and tap **Start the continuation**. A material has to be chosen here as well.

> After an E-STOP or a power failure the machine does not know where it stands. Home it first. Confirm the position by hand only when you are sure that it is right.

## Files {#files}

![The Files tab](files)

- **Upload** adds a program (.nc, .gcode) from a phone, a tablet or a computer.
- **Check** goes through the program without moving the machine and shows the cut length, the number of pierces, the time and the size.
- **Load for operation** opens the program in the Operation tab. Nothing starts.
- **Delete** is for the Admin only.

## Probing {#probe}

![The Probing tab](probe)

**Touch off** finds the surface of the sheet and sets Z0. Before you start it, the torch must be above the sheet, not above a hole or next to the sheet.

The result of the last measurement is on the right. When the machine does not find the sheet, it stops with an error, the torch stays off and Z is lifted.

After an update or a change of the switch you have to **Verify the input** once: press the switch by hand when the screen asks you to. Probing does not start without it.

The sheet map, if the machine has it, measures how warped the sheet is in several places and adjusts the height of the torch.

## Prepare: import of a drawing {#prep-import}

![Prepare, import](prep-import)

In Prepare you make a program from a drawing without a computer. The steps go from left to right, **Next** takes you further.

Tap **Choose DXF files**. You can choose several files at once. An outline must be closed, otherwise it is left out and the screen says so.

If you draw in Autodesk Fusion, there is also a post processor to download. It has not been verified in a real Fusion yet, so always check the program in the preview before the cut.

## Prepare: shapes without a drawing {#prep-shapes}

![Prepare, shapes](prep-shapes)

Simple parts need no drawing. Choose **Circle, Ring, Rectangle, Square, Triangle** or **Flange**, tap a dimension and enter the number.

Holes can be in the corners, in a grid, on a circle or one by one. At the end tap **Add to Parts**. Save a part you use often as a template.

A hole smaller than the thickness of the sheet cuts badly with plasma. The program warns you, it is better to drill it.

## Prepare: number of pieces {#prep-parts}

![Prepare, parts](prep-parts)

Set the **Qty** of every part. Remove a part you do not want. A part made in Shapes can be edited.

## Prepare: layout on the sheet {#prep-nest}

![Prepare, layout](prep-nest)

1. Enter the **width and height of the sheet**, or choose a remnant.
2. Check the **material**, the width of the cut depends on it.
3. Set the **distance between cuts** and the **rotation**. For a brushed sheet choose 180° only.

The parts are placed by themselves. You can move them with a finger, tap to select and rotate. A **red part** is too close to another one or off the sheet. The program is not made until you move it.

A change of the sheet or of the number of pieces calculates the layout again and drops the manual changes.

## Prepare: torch and nozzle {#prep-torch}

![Prepare, torch](prep-torch)

- **Lead-in length:** the torch pierces next to the part and only then reaches the outline.
- **Lead-out overlap:** the cut runs a little over its own start so that the part comes loose.
- **Safe Z height:** the height of the moves without cutting.
- **Smallest hole:** smaller holes are not cut.

The feed, the heights and the pierce time come from the table of materials.

## Prepare: export and cut {#prep-export}

![Prepare, export](prep-export)

Check the preview, the cut length and the warnings. Then tap **Save and open in Run**. The program never starts by itself.

Continue with the chapter Cutting step by step from setting the zero.

## Prepare: price {#prep-cost}

![Prepare, price](prep-cost)

Only the Admin sees the price. It is calculated from the finished layout: material, machine time, consumables and setup. The markup is added to the costs and VAT to the price.

- The **markup** is the percentage you add to the costs.
- The **margin** is the part of the price without VAT that you keep. A markup of 25 % is a margin of 20 %.

1. Fill in the rates and save them. They stay on the machine.
2. Enter the job number if you have one.
3. Tap **Make a quote**.

When a customer stands at the screen, tap **Hide costs**. Only the prices stay.

For a remnant only the used strip is charged. In the rates you can change it to the whole sheet or to the area of the parts only.

## Quote {#offer}

![Quote](offer)

1. Choose the customer from the list, or fill the data in and add them to the list.
2. Check the date, validity, delivery and payment terms.
3. You can change the name, quantity and price of the items. The buttons below them add your own item (transport, bending, welding). Enter your cost as well, otherwise the margin is wrong.
4. Enter a discount in percent or in euros.
5. Tap **PDF preview**. The quote is saved and gets its number.
6. **Download PDF** and, once the customer has it, **Mark as sent**.

![Preview of the quote](offer-preview)

The panel **Administrator only** shows the costs, profit and margin. It warns when the price is below the costs or below the minimum price of a job. None of it is in the PDF or the CSV.

> A sent quote cannot be overwritten. **Edit as a new version** makes a version with the same number and the original stays stored.

## Prepare: remnants {#prep-rest}

![Prepare, remnants](prep-rest)

After the layout store what is left of the sheet:

- **Cut off a rectangle:** the largest free piece.
- **Whole sheet with openings:** the sheet stays in one piece and the next parts are placed between the openings.
- **Enter by hand:** a piece you already have in the shop.

Write the label on the sheet with a marker too and note the place. Later tap **Use as the sheet**. When the remnant is gone, mark it as **Used**.

> For a sheet with openings the zero must be at exactly the same corner as before. Otherwise the torch ignites above a hole.

## History {#history}

![History, records](history)

Every started program is recorded by itself: job, time, material, number of pieces, cut length and result. Tap a record to open it, add a note or correct the job number.

At the top choose a period or search by the job. **Export CSV** saves a table for Excel. **Summaries** add up the work by job, day, week or month.

## History: consumables {#history-cons}

![History, consumables](history-cons)

The counters show how many pierces and minutes of the arc the nozzle and the electrode have behind them. After a change tap **Replaced**, the counter goes to zero.

The Admin sets the limits by the manual of the torch maker. A warning appears from 80 % of the limit. Always check the real wear by eye as well.

## History: quotes and customers {#history-quotes}

![History, quotes](history-quotes)

Only the Admin sees the quotes. Search by number, customer, job or part.

**More** shows the estimate and reality side by side and these buttons:

- **accepted, rejected:** the state of a sent quote.
- **Copy as new:** the same content with a new number and today's date.
- **Edit as a new version:** a change of a sent quote.

Reality is taken from the records with the same job number, so enter it when you start the program.

**Customers** holds the list of customers. A change there does not change the quotes you have stored.

## Materials {#materials}

![Materials](materials)

Choose the material and the thickness and tap **Use for cutting**. The heights and the pierce time are sent to the torch. **Set the current and the air pressure on the source yourself.**

The Admin changes the values. The table is a start, not a guarantee: cut a test piece first. The Admin marks values that worked as verified.

| What you see on the cut | What to try |
|---|---|
| A lot of dross below, comes off easily | cut faster |
| Hard dross, the cut does not go through | cut slower, check the current |
| The cut is slanted | check the nozzle and the cut height |
| The pierce splashes on the nozzle | raise the pierce height |

## Console {#console}

The console shows the messages of the machine and takes G-code commands. You do not need it for normal work.

> A command runs at once and the machine may move. Write only what you understand.

## Settings {#settings}

![Settings](settings)

In **General** every screen sets its language, light or dark look, size of the buttons, units and sounds. The other sections belong to the Admin. A change of the machine configuration can affect its motion, so always make a dry run after it.

## Settings: company and quotes {#set-offers}

![Company and quotes](set-offers)

The Admin fills in the company data once and they are on every new quote. The choice **Registered for VAT** changes the sums and the text in the PDF.

- **Issued by:** every user has their own name, contact and signature or stamp.
- **Numbers:** the number is given automatically and starts from one in a new year. A used number is never given again, not even after you delete the quote.
- **Default texts:** validity, delivery, payment terms and note. You can change them in the quote.

The data stay on the machine and in its backups only.

## Updates {#updates}

![Updates](updates)

The Admin starts an update while the machine stands still.

1. Tap **Check for updates**.
2. Read **What is new** and tap **Update**.
3. Wait until all steps are done. Do not switch the machine off. The screen then loads again by itself.

When something does not work, use **Roll back to the previous version**. The way back needs the internet too.

If the internet fails during the download, the old version stays and the machine keeps working. Start the update again later.

## Backups {#backups}

![Backups](backups)

**Create backup** stores the configuration of the machine, materials, users, history, rates, company data, customers and quotes. The backup stays in the machine, so **download** it to a computer from time to time.

A restore replaces the present data with those of the backup. The Admin does it.

## 3D print and mill {#other}

The **Print** and **Tools** tabs appear only on a 3D printer and a mill. On a printer you set temperatures, fans and filament. On a mill you choose a tool, measure its length and watch the spindle.

This manual is mainly about work with plasma.

## When something does not work {#trouble}

| What you see | What to do |
|---|---|
| **HOMING NEEDED** | Clear the way and tap Home (G28). |
| **E-STOP** | Remove the cause, release the button, tap Restart the controller and home the machine. |
| **ALARM, limit switch** | Check what stopped the machine. Then Restart the controller and home. |
| **The server does not answer** | Is the device in the same network and is the control unit of the machine on? It reconnects by itself. |
| **The program is out of the travel** | The zero is wrong. Set X, Y and Z on the sheet. |
| **The torch did not find the sheet** | The torch is not above the sheet, or the Z zero is too high or too low. |
| **The torch did not ignite** | Source, air, ground clamp, nozzle and the Arc OK cable. |
| **No material is chosen** | Choose a material, or confirm the values set in the torch. |
| **It asks for a PIN** | A login is needed to move the machine. |
| **A button is grey** | A program runs, the machine is not ready, or the Admin is needed. |

If you do not know what to do, take a photo of the screen with the message and call the Admin. Never work around an error by disconnecting a switch.
