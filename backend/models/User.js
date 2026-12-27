import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    password: {
      type: String,
      required: true,
      minlength: 6,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    // Old links keep working after the business is renamed.
    previousSlugs: {
      type: [String],
      default: [],
      index: true,
    },
    // Raised on password reset, which signs out every older login.
    tokenVersion: {
      type: Number,
      default: 0,
    },
    // Raised inside every transaction that takes money out of the wallet, so two
    // of them can never read the same balance at once.
    walletVersion: {
      type: Number,
      default: 0,
    },
    // Sample and demo businesses take pretend payments instead of Stripe.
    usesDemoPayments: {
      type: Boolean,
      default: false,
    },
    // Set only on a visitor's temporary demo, which is deleted after this time.
    demoExpiresAt: {
      type: Date,
      index: true,
    },
    businessName: {
      type: String,
      default: '',
      trim: true,
    },
    businessDescription: {
      type: String,
      default: '',
      trim: true,
    },
    brandTheme: {
      type: String,
      enum: ['emerald', 'indigo', 'rose', 'amber', 'slate'],
      default: 'emerald',
    },
    brandAccent: {
      type: String,
      default: '#047857',
    },
    timezone: {
      type: String,
      default: 'Asia/Kolkata',
    },
    googleRefreshToken: {
      type: String,
      default: '',
    },
    googleCalendarConnected: {
      type: Boolean,
      default: false,
    },
    googleCalendarId: {
      type: String,
      default: 'primary',
    },
    payoutDetails: {
      accountHolderName: {
        type: String,
        default: '',
        trim: true,
      },
      bankName: {
        type: String,
        default: '',
        trim: true,
      },
      accountLast4: {
        type: String,
        default: '',
      },
      ifsc: {
        type: String,
        default: '',
        trim: true,
        uppercase: true,
      },
      upiId: {
        type: String,
        default: '',
        trim: true,
      },
      isComplete: {
        type: Boolean,
        default: false,
      },
      updatedAt: {
        type: Date,
      },
    },
  },
  { timestamps: true }
);

const User = mongoose.model('User', userSchema);

export default User;
