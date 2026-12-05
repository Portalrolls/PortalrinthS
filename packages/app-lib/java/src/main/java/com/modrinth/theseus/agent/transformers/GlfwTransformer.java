package com.modrinth.theseus.agent.transformers;

import java.util.ArrayList;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.tree.ClassNode;
import org.objectweb.asm.tree.FrameNode;
import org.objectweb.asm.tree.InsnNode;
import org.objectweb.asm.tree.JumpInsnNode;
import org.objectweb.asm.tree.LabelNode;
import org.objectweb.asm.tree.MethodInsnNode;
import org.objectweb.asm.tree.MethodNode;
import org.objectweb.asm.tree.TryCatchBlockNode;

/**
 * Counts rendered frames: the game draws by handing each finished frame to
 * GLFW's {@code glfwSwapBuffers}, once per frame. That method is the perfect
 * probe point because LWJGL classes are never obfuscated and never remapped -
 * its name and descriptor are identical in every Minecraft version, on every
 * loader.
 *
 * <p>The injected call is wrapped in a catch-everything handler. The probe
 * lives in the agent's JAR, whose classes the game's own classloader can see
 * on some loaders and cannot see on others - where it cannot, the very first
 * rendered frame used to die on an unresolved reference (NoClassDefFoundError)
 * and took the whole launch with it. Now a game that cannot see the probe
 * simply runs without frame counting, byte-for-byte unaware of it. If the
 * method cannot be found with certainty, the transformer bails and the game
 * runs byte-for-byte as it would have without it.
 */
public final class GlfwTransformer extends ClassNodeTransformer {
    private static final String SWAP_BUFFERS_NAME = "glfwSwapBuffers";
    private static final String SWAP_BUFFERS_DESC = "(J)V";
    private static final String FRAME_HOOK = "com/modrinth/theseus/agent/FpsProbe";

    @Override
    protected boolean transform(ClassNode classNode) {
        MethodNode swapBuffers = null;
        for (final MethodNode method : classNode.methods) {
            if (method.name.equals(SWAP_BUFFERS_NAME) && method.desc.equals(SWAP_BUFFERS_DESC)) {
                if (swapBuffers != null) {
                    // Two methods by the same name and descriptor: do not
                    // guess which one draws frames.
                    return false;
                }
                swapBuffers = method;
            }
        }
        if (swapBuffers == null) {
            return false;
        }
        // A native or abstract method carries no bytecode: writing any into
        // it yields a class the verifier rejects, and the game dies on its
        // very first link of GLFW. Bail instead.
        if ((swapBuffers.access & (Opcodes.ACC_NATIVE | Opcodes.ACC_ABSTRACT)) != 0) {
            return false;
        }
        if (swapBuffers.instructions.size() == 0) {
            return false;
        }

        // frame() -> either it returned and we skip the handler (GOTO), or
        // anything at all went wrong - even the probe class failing to load -
        // and the handler drops the throwable and lets the frame proceed.
        final LabelNode hookStart = new LabelNode();
        final LabelNode hookFailed = new LabelNode();
        final LabelNode hookDone = new LabelNode();
        final MethodInsnNode frameCall =
                new MethodInsnNode(Opcodes.INVOKESTATIC, FRAME_HOOK, "frame", "()V", false);
        final JumpInsnNode skipHandler = new JumpInsnNode(Opcodes.GOTO, hookDone);

        final org.objectweb.asm.tree.InsnList hook = new org.objectweb.asm.tree.InsnList();
        hook.add(hookStart);
        hook.add(frameCall);
        hook.add(skipHandler);
        hook.add(hookFailed);
        if (needsStackMap(classNode)) {
            // An exception handler is entered with the throwable on the stack.
            hook.add(new FrameNode(
                    Opcodes.F_SAME1, 0, null, 1, new Object[] {"java/lang/Throwable"}));
        }
        hook.add(new InsnNode(Opcodes.POP));
        hook.add(hookDone);
        if (needsStackMap(classNode)) {
            // Fallthrough from the handler left the stack empty again.
            hook.add(new FrameNode(Opcodes.F_SAME, 0, null, 0, null));
        }
        swapBuffers.instructions.insert(hook);

        if (swapBuffers.tryCatchBlocks == null) {
            swapBuffers.tryCatchBlocks = new ArrayList<>();
        }
        // First so that, should the game's own bytecode ever carry a handler
        // over this spot, ours gets the first look at the throwable.
        swapBuffers.tryCatchBlocks.add(0, new TryCatchBlockNode(
                hookStart, hookFailed, hookFailed, "java/lang/Throwable"));
        return true;
    }
}
